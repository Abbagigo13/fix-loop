import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BrowserProvider } from "ethers";
import { ARC_TESTNET } from "../config/arc.js";

const LAST_WALLET_KEY = "fixloop:lastWalletRdns";

function getErrorCode(error) {
  return (
    error?.code ??
    error?.info?.error?.code ??
    error?.data?.originalError?.code ??
    error?.data?.code
  );
}

function isUserRejected(error) {
  return getErrorCode(error) === 4001 || error?.code === "ACTION_REJECTED";
}

function readLastWallet() {
  try {
    return window.localStorage.getItem(LAST_WALLET_KEY) || "";
  } catch {
    return "";
  }
}

function rememberLastWallet(rdns) {
  try {
    window.localStorage.setItem(LAST_WALLET_KEY, rdns);
  } catch {}
}

async function switchToArcTestnet(provider) {
  try {
    await provider.send("wallet_switchEthereumChain", [
      { chainId: ARC_TESTNET.chainIdHex },
    ]);
    return { switched: true, added: false };
  } catch (switchError) {
    if (getErrorCode(switchError) === 4902) {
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
      return { switched: true, added: true };
    }
    throw switchError;
  }
}

export function useWalletConnection({ onToast } = {}) {
  const [wallets, setWallets] = useState([]);
  const [discovering, setDiscovering] = useState(true);
  const [lastRdns, setLastRdns] = useState(readLastWallet);
  const [connectingRdns, setConnectingRdns] = useState(null);
  const [connected, setConnected] = useState(null);
  const [error, setError] = useState("");
  const [switching, setSwitching] = useState(false);

  const listenersRef = useRef(null);

  useEffect(() => {
    let active = true;

    const handleAnnounce = (event) => {
      const info = event?.detail?.info;
      const provider = event?.detail?.provider;
      if (!info || !provider || !info.rdns || !info.name) return;

      setWallets((previous) => {
        if (previous.some((wallet) => wallet.rdns === info.rdns)) {
          return previous;
        }
        return [
          ...previous,
          {
            name: info.name,
            icon: info.icon || "",
            rdns: info.rdns,
            provider,
          },
        ];
      });
    };

    window.addEventListener("eip6963:announceProvider", handleAnnounce);
    window.dispatchEvent(new Event("eip6963:requestProvider"));

    const timer = setTimeout(() => {
      if (active) setDiscovering(false);
    }, 400);

    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener("eip6963:announceProvider", handleAnnounce);
    };
  }, []);

  const detachListeners = useCallback(() => {
    const current = listenersRef.current;
    if (!current) return;
    try {
      current.provider.removeListener?.("accountsChanged", current.onAccountsChanged);
      current.provider.removeListener?.("chainChanged", current.onChainChanged);
    } catch {}
    listenersRef.current = null;
  }, []);

  const disconnect = useCallback(() => {
    detachListeners();
    setConnected(null);
    setConnectingRdns(null);
    setError("");
    onToast?.("info", "Wallet disconnected", "The wallet connection was cleared.");
  }, [detachListeners, onToast]);

  useEffect(() => {
    return () => detachListeners();
  }, [detachListeners]);

  const attachListeners = useCallback(
    (wallet, provider) => {
      const onAccountsChanged = (accounts) => {
        if (!Array.isArray(accounts) || accounts.length === 0) {
          disconnect();
          return;
        }
        const nextAccount = accounts[0];
        setConnected((previous) => {
          if (!previous || previous.wallet.rdns !== wallet.rdns) return previous;
          return { ...previous, account: nextAccount };
        });
      };

      const onChainChanged = (chainIdValue) => {
        const chainId =
          typeof chainIdValue === "string"
            ? Number.parseInt(chainIdValue, 16)
            : Number(chainIdValue);
        setConnected((previous) => {
          if (!previous || previous.wallet.rdns !== wallet.rdns) return previous;
          return { ...previous, chainId };
        });
        if (chainId === ARC_TESTNET.chainId) {
          setError("");
          onToast?.("success", "Network changed", "Wallet is now on Arc Testnet.");
        }
      };

      try {
        provider.on?.("accountsChanged", onAccountsChanged);
        provider.on?.("chainChanged", onChainChanged);
        listenersRef.current = { provider, onAccountsChanged, onChainChanged };
      } catch {}
    },
    [disconnect, onToast]
  );

  const sortedWallets = useMemo(() => {
    if (!lastRdns) return wallets;
    return [...wallets].sort((a, b) => {
      if (a.rdns === lastRdns) return -1;
      if (b.rdns === lastRdns) return 1;
      return 0;
    });
  }, [wallets, lastRdns]);

  const connect = useCallback(
    async (wallet) => {
      setError("");
      setConnectingRdns(wallet.rdns);

      try {
        let browserProvider = new BrowserProvider(wallet.provider);
        const accounts = await browserProvider.send("eth_requestAccounts", []);
        if (!accounts || accounts.length === 0) {
          throw new Error("No accounts were returned by the wallet.");
        }

        let network = await browserProvider.getNetwork();
        let switchInfo = null;

        if (network.chainId !== BigInt(ARC_TESTNET.chainId)) {
          try {
            switchInfo = await switchToArcTestnet(browserProvider);
            browserProvider = new BrowserProvider(wallet.provider);
            network = await browserProvider.getNetwork();
          } catch (switchError) {
            if (isUserRejected(switchError)) {
              setError("Network switch was rejected. Switch to Arc Testnet to publish.");
            } else {
              setError(
                "Could not switch to Arc Testnet. You can try switching manually from the report."
              );
            }
          }
        }

        const signer = await browserProvider.getSigner();
        const account = await signer.getAddress();
        const chainId = Number(network.chainId);

        detachListeners();
        attachListeners(wallet, wallet.provider);
        setConnected({
          wallet,
          account,
          chainId,
          browserProvider,
        });
        rememberLastWallet(wallet.rdns);
        setLastRdns(wallet.rdns);

        if (switchInfo?.switched) {
          onToast?.(
            "success",
            switchInfo.added ? "Arc Testnet added and selected" : "Switched to Arc Testnet",
            "Wallet is ready on Arc Testnet."
          );
        } else if (chainId === ARC_TESTNET.chainId) {
          onToast?.(
            "success",
            "Wallet connected",
            `${wallet.name} is connected on Arc Testnet.`
          );
        } else {
          onToast?.(
            "info",
            "Wallet connected",
            `${wallet.name} is connected, but it is not on Arc Testnet.`
          );
        }
      } catch (connectError) {
        if (isUserRejected(connectError)) {
          setError("Connection request was rejected in your wallet.");
        } else {
          setError(connectError?.message || "Could not connect wallet. Try again.");
        }
      } finally {
        setConnectingRdns(null);
      }
    },
    [attachListeners, detachListeners, onToast]
  );

  const switchNetwork = useCallback(async () => {
    if (!connected) return;
    setSwitching(true);
    setError("");
    try {
      const provider = new BrowserProvider(connected.wallet.provider);
      const switchInfo = await switchToArcTestnet(provider);
      const updatedProvider = new BrowserProvider(connected.wallet.provider);
      const network = await updatedProvider.getNetwork();
      setConnected((previous) =>
        previous
          ? {
              ...previous,
              chainId: Number(network.chainId),
              browserProvider: updatedProvider,
            }
          : previous
      );
      onToast?.(
        "success",
        switchInfo.added ? "Arc Testnet added and selected" : "Switched to Arc Testnet",
        "Wallet is ready on Arc Testnet."
      );
    } catch (switchError) {
      if (isUserRejected(switchError)) {
        setError("Network switch was rejected in your wallet.");
      } else {
        setError(
          "Could not switch to Arc Testnet. Add it manually using the Arc Testnet chain details."
        );
      }
    } finally {
      setSwitching(false);
    }
  }, [connected, onToast]);

  const clearError = useCallback(() => setError(""), []);

  return {
    wallets: sortedWallets,
    discovering,
    connectingRdns,
    connected,
    error,
    switching,
    connect,
    disconnect,
    switchNetwork,
    clearError,
  };
}
