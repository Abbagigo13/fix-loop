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
import ConnectWalletModal from "./ConnectWalletModal.jsx";
import { useWalletConnection } from "../hooks/useWalletConnection.js";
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

function shortenAddress(address) {
  if (!address) return "—";
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export default function OnChainReceiptPanel({ reportHash, contractSha256, onToast }) {
  const [receipt, setReceipt] = useState(null);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [pendingHash, setPendingHash] = useState("");
  const [publishError, setPublishError] = useState("");
  const [modalOpen, setModalOpen] = useState(false);

  const {
    wallets,
    discovering,
    connectingRdns,
    connected,
    error: walletError,
    switching,
    connect,
    disconnect,
    switchNetwork,
    clearError,
  } = useWalletConnection({ onToast });

  const isConnected = Boolean(connected);
  const isArcTestnet = connected?.chainId === ARC_TESTNET.chainId;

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

  useEffect(() => {
    if (connected && modalOpen) {
      setModalOpen(false);
    }
  }, [connected, modalOpen]);

  async function handlePublish() {
    if (!connected || connected.chainId !== ARC_TESTNET.chainId) return;
    setPublishError("");
    setPublishing(true);

    try {
      const provider = new BrowserProvider(connected.wallet.provider);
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

  const publishLabel = !isConnected
    ? "Connect wallet"
    : publishing
      ? "Publishing..."
      : "Publish on-chain receipt";
  const publishDisabled = isConnected
    ? !isArcTestnet || publishing || checking
    : false;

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

          {connected ? (
            <div className="wallet-connected-bar">
              <div className="wallet-connected-main">
                <span className="wallet-icon" aria-hidden="true">
                  {connected.wallet.icon ? (
                    <img src={connected.wallet.icon} alt="" className="wallet-icon-img" />
                  ) : (
                    <span className="wallet-icon-fallback">
                      {connected.wallet.name.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                </span>
                <div style={{ minWidth: 0 }}>
                  <div className="wallet-row-name">{connected.wallet.name}</div>
                  <div className="wallet-row-sub mono">{shortenAddress(connected.account)}</div>
                </div>
              </div>
              <div className="wallet-connected-actions">
                <span className={`badge ${isArcTestnet ? "badge-success" : "badge-warning"}`}>
                  {isArcTestnet ? "Arc Testnet" : "Wrong network"}
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setModalOpen(true)}
                >
                  Manage
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={disconnect}
                >
                  Disconnect
                </button>
              </div>
            </div>
          ) : null}

          {!modalOpen && connected && !isArcTestnet ? (
            <div className="inline-alert is-warning">
              <AlertTriangle size={16} aria-hidden="true" />
              <span style={{ flex: 1 }}>
                {walletError || "Wrong network. Switch to Arc Testnet to publish."}
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={switchNetwork}
                disabled={switching}
              >
                {switching ? <Loader2 size={13} className="spin" /> : null}
                Switch to Arc Testnet
              </button>
            </div>
          ) : null}

          {!modalOpen && walletError && (!connected || isArcTestnet) ? (
            <div className="inline-alert" role="alert">
              <AlertTriangle size={16} aria-hidden="true" />
              <span>{walletError}</span>
            </div>
          ) : null}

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
              <div className="report-link-row">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    if (!isConnected) {
                      setModalOpen(true);
                    } else {
                      handlePublish();
                    }
                  }}
                  disabled={publishDisabled}
                >
                  {publishing ? (
                    <Loader2 size={15} className="spin" />
                  ) : !isConnected ? (
                    <Wallet size={15} />
                  ) : (
                    <ShieldCheck size={15} />
                  )}
                  {publishLabel}
                </button>
              </div>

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

      <ConnectWalletModal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          clearError();
        }}
        wallets={wallets}
        discovering={discovering}
        connectingRdns={connectingRdns}
        connected={connected}
        error={walletError}
        onSelect={connect}
        onDisconnect={disconnect}
        onSwitchNetwork={switchNetwork}
        switching={switching}
      />
    </section>
  );
}
