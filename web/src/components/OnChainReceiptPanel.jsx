import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { BrowserProvider, Contract, JsonRpcProvider } from "ethers";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Info,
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

function getErrorCode(error) {
  return (
    error?.code ??
    error?.info?.error?.code ??
    error?.data?.originalError?.code ??
    error?.data?.code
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
  const [publishStage, setPublishStage] = useState("idle");
  const [publishNotice, setPublishNotice] = useState(null);
  const [pendingHash, setPendingHash] = useState("");
  const [pendingTimedOut, setPendingTimedOut] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);

  const cancelWalletRef = useRef(null);
  const walletTimeoutRef = useRef(null);
  const txTimeoutRef = useRef(null);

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
  const isBusy =
    publishStage === "preparing" ||
    publishStage === "waiting_wallet" ||
    publishStage === "pending";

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

  useEffect(() => {
    if (isArcTestnet && publishNotice?.code === "wrong_network") {
      setPublishNotice(null);
    }
  }, [isArcTestnet, publishNotice]);

  useEffect(() => {
    return () => {
      if (walletTimeoutRef.current) clearTimeout(walletTimeoutRef.current);
      if (txTimeoutRef.current) clearTimeout(txTimeoutRef.current);
      if (cancelWalletRef.current) cancelWalletRef.current();
    };
  }, []);

  async function classifyPublishError(error, context = {}) {
    const code = getErrorCode(error);
    const message = `${error?.shortMessage || ""} ${error?.message || ""}`.toLowerCase();

    if (code === "ACTION_REJECTED" || code === 4001 || /user rejected|rejected|denied transaction signature/.test(message)) {
      return {
        kind: "error",
        code: "rejected",
        message: "Transaction was rejected in your wallet.",
        action: "retry",
      };
    }

    if (
      code === "INSUFFICIENT_FUNDS" ||
      /insufficient funds|insufficient balance|exceeds balance/.test(message)
    ) {
      return {
        kind: "warning",
        code: "no_gas",
        message: "This account has no Arc Testnet USDC for gas. Get some from faucet.circle.com",
        link: { href: ARC_TESTNET.faucetUrl, label: "Open faucet" },
      };
    }

    if (code === 4902 || /wrong network|unrecognized chain|chain id/.test(message)) {
      return {
        kind: "warning",
        code: "wrong_network",
        message: "Your wallet is on a different network. Switch to Arc Testnet in your wallet.",
        action: "switch_network",
      };
    }

    if (context.contract && context.reportHashBytes) {
      try {
        const existing = await context.contract.getReceipt(context.reportHashBytes);
        if (existing.exists) {
          setReceipt(receiptFromResult(existing));
          return {
            kind: "info",
            code: "already_published",
            message: "This report has already been published on-chain.",
          };
        }
      } catch {}
    }

    if (/already published|AlreadyPublished/i.test(message)) {
      return {
        kind: "info",
        code: "already_published",
        message: "This report has already been published on-chain.",
      };
    }

    return {
      kind: "error",
      code: "unknown",
      message: "Could not publish the receipt. Check your wallet, Arc Testnet network, and try again.",
      action: "retry",
    };
  }

  function clearWalletWaitRefs() {
    if (walletTimeoutRef.current) {
      clearTimeout(walletTimeoutRef.current);
      walletTimeoutRef.current = null;
    }
    cancelWalletRef.current = null;
  }

  function cancelWalletWait() {
    if (cancelWalletRef.current) {
      cancelWalletRef.current();
    }
  }

  async function handlePublish() {
    if (!connected) return;

    setPublishNotice(null);
    setPendingTimedOut(false);
    setPublishStage("preparing");

    let provider;
    let contract;
    let reportHashBytes;

    try {
      provider = new BrowserProvider(connected.wallet.provider);
      const network = await provider.getNetwork();
      if (network.chainId !== BigInt(ARC_TESTNET.chainId)) {
        setPublishStage("idle");
        setPublishNotice({
          kind: "warning",
          code: "wrong_network",
          message: "Your wallet is on a different network. Switch to Arc Testnet in your wallet.",
          action: "switch_network",
        });
        return;
      }

      const signer = await provider.getSigner();
      const account = await signer.getAddress();
      const balance = await provider.getBalance(account);
      if (balance === 0n) {
        setPublishStage("idle");
        setPublishNotice({
          kind: "warning",
          code: "no_gas",
          message: "This account has no Arc Testnet USDC for gas. Get some from faucet.circle.com",
          link: { href: ARC_TESTNET.faucetUrl, label: "Open faucet" },
        });
        return;
      }

      contract = new Contract(REGISTRY_ADDRESS, REGISTRY_ABI, signer);
      reportHashBytes = normalizeBytes32Hex(reportHash);
      const contractHashBytes = normalizeBytes32Hex(contractSha256);

      const existing = await contract.getReceipt(reportHashBytes);
      if (existing.exists) {
        setReceipt(receiptFromResult(existing));
        setPublishStage("idle");
        return;
      }

      try {
        await contract.publish.estimateGas(reportHashBytes, contractHashBytes);
      } catch (estimateError) {
        console.error("[FixLoop] estimateGas failed:", estimateError);
        const notice = await classifyPublishError(estimateError, {
          contract,
          reportHashBytes,
        });
        if (notice.code === "unknown") {
          notice.message =
            "The transaction could not be estimated. The contract may revert or your wallet may be on the wrong network.";
        }
        setPublishNotice(notice.code === "already_published" ? null : notice);
        setPublishStage("idle");
        return;
      }

      setPublishStage("waiting_wallet");

      const sendPromise = contract.publish(reportHashBytes, contractHashBytes);
      sendPromise.catch(() => {});

      const cancelPromise = new Promise((_, reject) => {
        cancelWalletRef.current = () =>
          reject(
            Object.assign(new Error("Wallet confirmation wait cancelled."), {
              code: "WALLET_WAIT_CANCELLED",
            })
          );
      });

      const walletTimeoutPromise = new Promise((_, reject) => {
        walletTimeoutRef.current = setTimeout(
          () =>
            reject(
              Object.assign(new Error("Wallet response timeout."), {
                code: "WALLET_TIMEOUT",
              })
            ),
          60000
        );
      });

      let tx;
      try {
        tx = await Promise.race([sendPromise, cancelPromise, walletTimeoutPromise]);
      } catch (waitError) {
        clearWalletWaitRefs();
        setPublishStage("idle");
        if (waitError?.code === "WALLET_WAIT_CANCELLED") {
          setPublishNotice({
            kind: "info",
            code: "cancelled",
            message: "Stopped waiting for wallet confirmation.",
          });
          return;
        }
        if (waitError?.code === "WALLET_TIMEOUT") {
          setPublishNotice({
            kind: "error",
            code: "wallet_timeout",
            message:
              "No response from the wallet. Check that your wallet is unlocked and on Arc Testnet, then try again.",
            action: "retry",
          });
          return;
        }
        console.error("[FixLoop] Wallet send failed:", waitError);
        const notice = await classifyPublishError(waitError, {
          contract,
          reportHashBytes,
        });
        setPublishNotice(notice.code === "already_published" ? null : notice);
        return;
      }

      clearWalletWaitRefs();
      setPendingHash(tx.hash);
      setPendingTimedOut(false);
      setPublishStage("pending");

      const receiptPromise = tx.wait();
      receiptPromise.catch(() => {});

      const txTimeoutPromise = new Promise((_, reject) => {
        txTimeoutRef.current = setTimeout(
          () =>
            reject(
              Object.assign(new Error("Transaction pending timeout."), {
                code: "TX_PENDING_TIMEOUT",
              })
            ),
          90000
        );
      });

      let txReceipt;
      try {
        txReceipt = await Promise.race([receiptPromise, txTimeoutPromise]);
      } catch (txWaitError) {
        if (txTimeoutRef.current) {
          clearTimeout(txTimeoutRef.current);
          txTimeoutRef.current = null;
        }
        if (txWaitError?.code === "TX_PENDING_TIMEOUT") {
          setPendingTimedOut(true);
          setPublishStage("pending_timeout");
          return;
        }
        console.error("[FixLoop] Transaction failed while waiting:", txWaitError);
        setPendingHash("");
        setPublishStage("idle");
        const notice = await classifyPublishError(txWaitError, {
          contract,
          reportHashBytes,
        });
        setPublishNotice(notice.code === "already_published" ? null : notice);
        return;
      }

      if (txTimeoutRef.current) {
        clearTimeout(txTimeoutRef.current);
        txTimeoutRef.current = null;
      }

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
      setPendingTimedOut(false);
      setPublishStage("idle");
      onToast?.("success", "Receipt published", "The report hash is now recorded on Arc Testnet.");
    } catch (error) {
      console.error("[FixLoop] Publish receipt failed:", error);
      clearWalletWaitRefs();
      if (txTimeoutRef.current) {
        clearTimeout(txTimeoutRef.current);
        txTimeoutRef.current = null;
      }
      setPendingHash("");
      setPendingTimedOut(false);
      setPublishStage("idle");
      const notice = await classifyPublishError(error, {
        contract,
        reportHashBytes,
      });
      setPublishNotice(notice.code === "already_published" ? null : notice);
    }
  }

  const publishLabel = !isConnected
    ? "Connect wallet"
    : publishStage === "preparing"
      ? "Preparing..."
      : publishStage === "waiting_wallet"
        ? "Waiting for wallet..."
        : publishStage === "pending" || publishStage === "pending_timeout"
          ? "Pending confirmation..."
          : "Publish on-chain receipt";

  const publishDisabled = isConnected
    ? !isArcTestnet || publishStage !== "idle" || checking
    : false;

  const showNetworkAlert =
    !modalOpen &&
    connected &&
    (!isArcTestnet || publishNotice?.code === "wrong_network");

  const genericNotice =
    !modalOpen && !showNetworkAlert && publishNotice && publishNotice.code !== "wrong_network"
      ? publishNotice
      : null;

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

          {showNetworkAlert ? (
            <div className="inline-alert is-warning">
              <AlertTriangle size={16} aria-hidden="true" />
              <span style={{ flex: 1 }}>
                {publishNotice?.code === "wrong_network"
                  ? publishNotice.message
                  : walletError || "Wrong network. Switch to Arc Testnet to publish."}
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={switchNetwork}
                disabled={switching}
              >
                {switching ? <Loader2 size={13} className="spin" /> : null}
                Add / switch to Arc Testnet
              </button>
            </div>
          ) : null}

          {genericNotice ? (
            <div
              className={`inline-alert ${
                genericNotice.kind === "warning"
                  ? "is-warning"
                  : genericNotice.kind === "info"
                    ? "is-info"
                    : ""
              }`}
              role={genericNotice.kind === "info" ? "status" : "alert"}
            >
              {genericNotice.kind === "info" ? (
                <Info size={16} aria-hidden="true" />
              ) : (
                <AlertTriangle size={16} aria-hidden="true" />
              )}
              <span style={{ flex: 1 }}>
                {genericNotice.message}
                {genericNotice.link ? (
                  <>
                    {" "}
                    <a
                      href={genericNotice.link.href}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {genericNotice.link.label} <ExternalLink size={12} />
                    </a>
                  </>
                ) : null}
              </span>
              {genericNotice.action === "retry" ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={handlePublish}
                  disabled={isBusy}
                >
                  <RefreshCw size={13} />
                  Retry
                </button>
              ) : null}
              {genericNotice.action === "switch_network" ? (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={switchNetwork}
                  disabled={switching}
                >
                  {switching ? <Loader2 size={13} className="spin" /> : null}
                  Add / switch to Arc Testnet
                </button>
              ) : null}
            </div>
          ) : null}

          {!modalOpen &&
          !showNetworkAlert &&
          !publishNotice &&
          walletError &&
          (!connected || isArcTestnet) ? (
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
                  {isBusy ? (
                    <Loader2 size={15} className="spin" />
                  ) : !isConnected ? (
                    <Wallet size={15} />
                  ) : (
                    <ShieldCheck size={15} />
                  )}
                  {publishLabel}
                </button>
              </div>

              {publishStage === "waiting_wallet" ? (
                <div className="inline-alert is-info" role="status">
                  <Loader2 size={16} className="spin" aria-hidden="true" />
                  <div style={{ flex: 1 }}>
                    <strong>Waiting for wallet confirmation</strong>
                    <div>
                      Open your wallet and confirm. If no popup appears, click the wallet icon in
                      your browser toolbar.
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={cancelWalletWait}
                  >
                    Cancel
                  </button>
                </div>
              ) : null}

              {pendingHash ? (
                <div
                  className={`inline-alert ${pendingTimedOut ? "is-warning" : "is-info"}`}
                  role="status"
                >
                  {pendingTimedOut ? (
                    <AlertTriangle size={16} aria-hidden="true" />
                  ) : (
                    <Loader2 size={16} className="spin" aria-hidden="true" />
                  )}
                  <div style={{ flex: 1 }}>
                    <strong>
                      {pendingTimedOut ? "Transaction still pending" : "Transaction pending"}
                    </strong>
                    <div>
                      <a
                        href={explorerTxUrl(pendingHash)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {pendingHash} <ExternalLink size={12} />
                      </a>
                    </div>
                    {pendingTimedOut ? (
                      <div>
                        Transaction is still pending after 90 seconds. Check the explorer for
                        confirmation.
                      </div>
                    ) : null}
                  </div>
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
