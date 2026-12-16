import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { BrowserProvider, Contract, JsonRpcProvider } from "ethers";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import {
  ARC_TESTNET,
  REGISTRY_ABI,
  REGISTRY_ADDRESS,
  explorerAddressUrl,
  explorerTxUrl,
  normalizeBytes32Hex,
} from "../config/arc.js";

function isUserRejected(error) {
  return (
    error?.code === "ACTION_REJECTED" ||
    error?.code === 4001 ||
    error?.info?.error?.code === 4001
  );
}

function formatTimestamp(timestamp) {
  if (!timestamp) return "—";
  const date = new Date(Number(timestamp) * 1000);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toISOString();
}

function receiptFromResult(result, txHash = "") {
  return {
    publisher: result.publisher,
    timestamp: Number(result.timestamp),
    contractHash: result.contractHash,
    exists: Boolean(result.exists),
    txHash,
  };
}

export default function OnChainReceiptPanel({ reportHash, contractSha256, onToast }) {
  const [receipt, setReceipt] = useState(null);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [pendingHash, setPendingHash] = useState("");
  const [publishError, setPublishError] = useState("");
  const [wrongNetwork, setWrongNetwork] = useState(false);
  const [switching, setSwitching] = useState(false);

  const hasWallet = typeof window !== "undefined" && Boolean(window.ethereum);

  const checkReceipt = useCallback(async () => {
    if (!REGISTRY_ADDRESS) return;
    setChecking(true);
    setCheckError("");
    try {
      const provider = new JsonRpcProvider(ARC_TESTNET.rpcUrl);
      const contract = new Contract(REGISTRY_ADDRESS, REGISTRY_ABI, provider);
      const result = await contract.getReceipt(normalizeBytes32Hex(reportHash));
      if (result.exists) {
        setReceipt(receiptFromResult(result));
      } else {
        setReceipt(null);
      }
    } catch {
      setCheckError("Could not check the registry right now. Retry the check.");
    } finally {
      setChecking(false);
    }
  }, [reportHash]);

  useEffect(() => {
    checkReceipt();
  }, [checkReceipt]);

  async function handleSwitchNetwork() {
    setSwitching(true);
    setPublishError("");
    try {
      if (!window.ethereum) return;
      const provider = new BrowserProvider(window.ethereum);
      try {
        await provider.send("wallet_switchEthereumChain", [
          { chainId: ARC_TESTNET.chainIdHex },
        ]);
      } catch (switchError) {
        const code = switchError?.code ?? switchError?.info?.error?.code;
        if (code === 4902) {
          await provider.send("wallet_addEthereumChain", [
            {
              chainId: ARC_TESTNET.chainIdHex,
              chainName: ARC_TESTNET.chainName,
              nativeCurrency: ARC_TESTNET.nativeCurrency,
              rpcUrls: [ARC_TESTNET.rpcUrl],
              blockExplorerUrls: [ARC_TESTNET.blockExplorerUrl],
            },
          ]);
          await provider.send("wallet_switchEthereumChain", [
            { chainId: ARC_TESTNET.chainIdHex },
          ]);
        } else {
          throw switchError;
        }
      }
      setWrongNetwork(false);
      onToast?.("success", "Network switched", "Wallet is now on Arc Testnet.");
    } catch (error) {
      if (isUserRejected(error)) {
        setPublishError("Network switch was rejected in your wallet.");
      } else {
        setPublishError(
          "Could not switch to Arc Testnet. Add it manually using the Arc Testnet chain details."
        );
      }
    } finally {
      setSwitching(false);
    }
  }

  async function handlePublish() {
    setPublishError("");
    setWrongNetwork(false);
    if (!window.ethereum) {
      setPublishError("No browser wallet detected. Install a wallet to publish.");
      return;
    }

    let provider;
    try {
      provider = new BrowserProvider(window.ethereum);
      await provider.send("eth_requestAccounts", []);
      const network = await provider.getNetwork();
      if (network.chainId !== BigInt(ARC_TESTNET.chainId)) {
        setWrongNetwork(true);
        setPublishError("Wrong network. Switch your wallet to Arc Testnet to publish.");
        return;
      }

      setPublishing(true);
      const signer = await provider.getSigner();
      const contract = new Contract(REGISTRY_ADDRESS, REGISTRY_ABI, signer);
      const reportHashBytes = normalizeBytes32Hex(reportHash);
      const contractHashBytes = normalizeBytes32Hex(contractSha256);

      const existing = await contract.getReceipt(reportHashBytes);
      if (existing.exists) {
        setReceipt(receiptFromResult(existing));
        setPublishing(false);
        return;
      }

      const tx = await contract.publish(reportHashBytes, contractHashBytes);
      setPendingHash(tx.hash);
      const txReceipt = await tx.wait();
      const block = await provider.getBlock(txReceipt.blockNumber);
      const stored = await contract.getReceipt(reportHashBytes);

      setReceipt({
        publisher: stored.publisher,
        timestamp: Number(stored.timestamp || block?.timestamp || 0n),
        contractHash: stored.contractHash,
        exists: true,
        txHash: tx.hash,
      });
      setPendingHash("");
      setPublishing(false);
      onToast?.("success", "Receipt published", "The report hash is now recorded on Arc Testnet.");
    } catch (error) {
      setPublishing(false);
      setPendingHash("");
      if (isUserRejected(error)) {
        setPublishError("Transaction was rejected in your wallet.");
        return;
      }
      const message = error?.shortMessage || error?.message || "";
      if (/already published|AlreadyPublished/i.test(message)) {
        await checkReceipt();
        setPublishError("");
        return;
      }
      setPublishError(
        "Could not publish the receipt. Check your wallet, Arc Testnet network, and try again."
      );
    }
  }

  return (
    <section className="report-section onchain-panel">
      <div className="report-section-head">
        <div>
          <div className="card-kicker">On-chain receipt</div>
          <h2>Publish on-chain receipt</h2>
        </div>
        {receipt ? <span className="badge badge-success">published</span> : null}
      </div>

      {!REGISTRY_ADDRESS ? (
        <div className="inline-alert is-warning">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>Registry not deployed yet.</span>
        </div>
      ) : (
        <>
          <p className="report-muted">
            Publish <code>reportHash</code> and the contract SHA-256 to{" "}
            <code>FixLoopRegistry</code> on Arc Testnet. Anyone can look up the receipt at{" "}
            <Link to="/app/verify">/app/verify</Link>.
          </p>

          {checking ? (
            <div className="inline-alert is-info">
              <Loader2 size={16} className="spin" aria-hidden="true" />
              <span>Checking the registry for an existing receipt...</span>
            </div>
          ) : null}

          {checkError ? (
            <div className="inline-alert" role="alert">
              <AlertTriangle size={16} aria-hidden="true" />
              <span style={{ flex: 1 }}>{checkError}</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={checkReceipt}>
                <RefreshCw size={13} />
                Retry
              </button>
            </div>
          ) : null}

          {receipt ? (
            <div className="onchain-receipt-card">
              <div className="onchain-receipt-head">
                <div>
                  <CheckCircle2 size={17} aria-hidden="true" />
                  <strong>Already published</strong>
                </div>
                <span className="badge badge-success">receipt exists</span>
              </div>
              <div className="report-grid onchain-grid">
                <div className="report-metric">
                  <div className="metric-label">Publisher</div>
                  <div className="report-metric-value mono">{receipt.publisher}</div>
                </div>
                <div className="report-metric">
                  <div className="metric-label">Block timestamp</div>
                  <div className="report-metric-value">{formatTimestamp(receipt.timestamp)}</div>
                </div>
                <div className="report-metric">
                  <div className="metric-label">Contract hash</div>
                  <div className="report-metric-value mono">{receipt.contractHash}</div>
                </div>
                <div className="report-metric">
                  <div className="metric-label">Explorer</div>
                  <div className="report-metric-value">
                    <a
                      href={explorerAddressUrl(REGISTRY_ADDRESS)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Registry contract <ExternalLink size={12} />
                    </a>
                    {receipt.txHash ? (
                      <>
                        {" · "}
                        <a href={explorerTxUrl(receipt.txHash)} target="_blank" rel="noreferrer">
                          Transaction <ExternalLink size={12} />
                        </a>
                      </>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <>
              {!hasWallet ? (
                <div className="inline-alert is-warning">
                  <Wallet size={16} aria-hidden="true" />
                  <span>
                    No browser wallet detected. Install a MetaMask-style wallet to publish:{" "}
                    <a href="https://metamask.io/download/" target="_blank" rel="noreferrer">
                      metamask.io/download
                    </a>
                  </span>
                </div>
              ) : (
                <div className="report-link-row">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={handlePublish}
                    disabled={publishing || checking}
                  >
                    {publishing ? (
                      <Loader2 size={15} className="spin" />
                    ) : (
                      <ShieldCheck size={15} />
                    )}
                    {publishing ? "Publishing..." : "Publish on-chain receipt"}
                  </button>
                </div>
              )}

              {pendingHash ? (
                <div className="inline-alert is-info">
                  <Loader2 size={16} className="spin" aria-hidden="true" />
                  <span>
                    Transaction pending:{" "}
                    <a href={explorerTxUrl(pendingHash)} target="_blank" rel="noreferrer">
                      {pendingHash} <ExternalLink size={12} />
                    </a>
                  </span>
                </div>
              ) : null}

              {wrongNetwork ? (
                <div className="inline-alert is-warning">
                  <AlertTriangle size={16} aria-hidden="true" />
                  <span style={{ flex: 1 }}>
                    Wrong network. Switch to Arc Testnet (chain ID {ARC_TESTNET.chainId}).
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleSwitchNetwork}
                    disabled={switching}
                  >
                    {switching ? <Loader2 size={13} className="spin" /> : null}
                    Add / switch to Arc Testnet
                  </button>
                </div>
              ) : null}

              {publishError ? (
                <div className="inline-alert" role="alert">
                  <AlertTriangle size={16} aria-hidden="true" />
                  <span>{publishError}</span>
                </div>
              ) : null}
            </>
          )}
        </>
      )}
    </section>
  );
}
