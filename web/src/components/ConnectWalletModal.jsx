import { useEffect, useRef } from "react";
import {
  AlertTriangle,
  ChevronRight,
  ExternalLink,
  Loader2,
  Wallet,
  X,
} from "lucide-react";
import { ARC_TESTNET } from "../config/arc.js";

const INSTALL_LINKS = [
  { name: "MetaMask", url: "https://metamask.io/download/" },
  { name: "Rabby", url: "https://rabby.io/" },
  { name: "Rainbow", url: "https://rainbow.me/" },
  { name: "OKX Wallet", url: "https://www.okx.com/web3" },
];

function shortenAddress(address) {
  if (!address) return "—";
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

function WalletIcon({ wallet, size = "normal" }) {
  return (
    <span className={`wallet-icon wallet-icon-${size}`} aria-hidden="true">
      {wallet?.icon ? (
        <img src={wallet.icon} alt="" className="wallet-icon-img" />
      ) : (
        <span className="wallet-icon-fallback">
          {(wallet?.name || "W").slice(0, 1).toUpperCase()}
        </span>
      )}
    </span>
  );
}

export default function ConnectWalletModal({
  open,
  onClose,
  wallets,
  discovering,
  connectingRdns,
  connected,
  error,
  onSelect,
  onDisconnect,
  onSwitchNetwork,
  switching,
}) {
  const modalRef = useRef(null);
  const previousFocusRef = useRef(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return undefined;

    previousFocusRef.current = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const getFocusable = () => {
      if (!modalRef.current) return [];
      return Array.from(
        modalRef.current.querySelectorAll(
          'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((element) => element.offsetParent !== null);
    };

    const focusTimer = setTimeout(() => {
      const focusable = getFocusable();
      if (focusable.length > 0) {
        focusable[0].focus();
      } else {
        modalRef.current?.focus();
      }
    }, 0);

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current?.();
        return;
      }
      if (event.key !== "Tab") return;

      const focusable = getFocusable();
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      clearTimeout(focusTimer);
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      const previous = previousFocusRef.current;
      if (previous && typeof previous.focus === "function") {
        previous.focus();
      }
    };
  }, [open]);

  if (!open) return null;

  const isArcTestnet = connected?.chainId === ARC_TESTNET.chainId;

  return (
    <div
      className="wallet-modal-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onCloseRef.current?.();
        }
      }}
    >
      <div
        ref={modalRef}
        className="wallet-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="wallet-modal-title"
        tabIndex={-1}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="wallet-modal-top">
          <div className="wallet-modal-kicker mono">
            <Wallet size={13} />
            CONNECT WALLET
          </div>
          <button
            type="button"
            className="wallet-modal-close"
            onClick={() => onCloseRef.current?.()}
            aria-label="Close wallet modal"
          >
            <X size={18} />
          </button>
        </div>

        <h2 id="wallet-modal-title" className="wallet-modal-title">
          Choose your wallet
        </h2>
        <p className="wallet-modal-subtitle">
          Use a browser extension you already have.
        </p>

        {connected ? (
          <div className="wallet-connected-card">
            <div className="wallet-connected-main">
              <WalletIcon wallet={connected.wallet} size="large" />
              <div style={{ minWidth: 0 }}>
                <div className="wallet-row-name">{connected.wallet.name}</div>
                <div className="wallet-row-sub mono">{shortenAddress(connected.account)}</div>
              </div>
            </div>
            <div className="wallet-connected-status">
              <span className={`badge ${isArcTestnet ? "badge-success" : "badge-warning"}`}>
                {isArcTestnet ? "Connected on Arc Testnet" : "Wrong network"}
              </span>
            </div>

            {!isArcTestnet ? (
              <div className="inline-alert is-warning">
                <AlertTriangle size={16} aria-hidden="true" />
                <span style={{ flex: 1 }}>
                  {error || "Wrong network. Switch to Arc Testnet to publish."}
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={onSwitchNetwork}
                  disabled={switching}
                >
                  {switching ? <Loader2 size={13} className="spin" /> : null}
                  Switch to Arc Testnet
                </button>
              </div>
            ) : error ? (
              <div className="inline-alert" role="alert">
                <AlertTriangle size={16} aria-hidden="true" />
                <span>{error}</span>
              </div>
            ) : null}

            <div className="wallet-connected-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onDisconnect}
              >
                Disconnect
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => onCloseRef.current?.()}
              >
                Close
              </button>
            </div>
          </div>
        ) : (
          <>
            {error ? (
              <div className="inline-alert wallet-modal-error" role="alert">
                <AlertTriangle size={16} aria-hidden="true" />
                <span>{error}</span>
              </div>
            ) : null}

            {discovering ? (
              <div className="wallet-list" aria-label="Discovering wallets">
                {Array.from({ length: 4 }).map((_, index) => (
                  <div key={index} className="wallet-row wallet-row-skeleton">
                    <span className="skeleton wallet-skeleton-icon" />
                    <span className="wallet-row-text">
                      <span className="skeleton wallet-skeleton-line" style={{ width: "44%" }} />
                      <span
                        className="skeleton wallet-skeleton-line"
                        style={{ width: "30%", height: 9 }}
                      />
                    </span>
                  </div>
                ))}
              </div>
            ) : wallets.length === 0 ? (
              <div className="wallet-empty">
                <div className="wallet-empty-icon" aria-hidden="true">
                  <Wallet size={22} />
                </div>
                <h3>No EIP-6963 wallet found</h3>
                <p>
                  FixLoop only lists wallets that announce themselves with EIP-6963. Install an
                  EIP-6963 compatible wallet, then refresh this page.
                </p>
                <div className="wallet-install-links">
                  {INSTALL_LINKS.map((link) => (
                    <a
                      key={link.name}
                      href={link.url}
                      target="_blank"
                      rel="noreferrer"
                      className="wallet-install-link"
                    >
                      {link.name}
                      <ExternalLink size={12} />
                    </a>
                  ))}
                </div>
              </div>
            ) : (
              <div className="wallet-list">
                {wallets.map((wallet) => {
                  const isConnecting = connectingRdns === wallet.rdns;
                  const disabled = Boolean(connectingRdns);
                  return (
                    <button
                      key={wallet.rdns}
                      type="button"
                      className={`wallet-row ${isConnecting ? "is-connecting" : ""}`}
                      onClick={() => onSelect(wallet)}
                      disabled={disabled}
                      aria-label={`Connect ${wallet.name}`}
                      aria-busy={isConnecting}
                    >
                      <WalletIcon wallet={wallet} />
                      <span className="wallet-row-text">
                        <span className="wallet-row-name">{wallet.name}</span>
                        <span className="wallet-row-sub">
                          {isConnecting ? "Connecting..." : "Browser extension"}
                        </span>
                      </span>
                      {isConnecting ? (
                        <Loader2 size={17} className="spin wallet-row-chevron" />
                      ) : (
                        <ChevronRight size={17} className="wallet-row-chevron" />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}

        <div className="wallet-modal-footer mono">
          <span className="wallet-footer-dot" aria-hidden="true" />
          Arc Testnet only · Arc Testnet is added and selected for you
        </div>
      </div>
    </div>
  );
}
