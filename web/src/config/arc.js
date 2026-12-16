export const ARC_TESTNET = {
  chainId: 5042002,
  chainIdHex: "0x4cef52",
  chainName: "Arc Testnet",
  rpcUrl: "https://rpc.testnet.arc.io",
  wsUrl: "wss://rpc.testnet.arc.io",
  nativeCurrency: {
    name: "USDC",
    symbol: "USDC",
    decimals: 18,
  },
  blockExplorerUrl: "https://explorer.testnet.arc.io",
  faucetUrl: "https://faucet.circle.com",
};

export const REGISTRY_ADDRESS = (import.meta.env.VITE_REGISTRY_ADDRESS || "").trim();

export const REGISTRY_ABI = [
  "function publish(bytes32 reportHash, bytes32 contractHash)",
  "function getReceipt(bytes32 reportHash) view returns (tuple(address publisher, uint64 timestamp, bytes32 contractHash, bool exists))",
  "event ReportPublished(bytes32 indexed reportHash, address indexed publisher, bytes32 contractHash, uint64 timestamp)",
];

export function explorerAddressUrl(address) {
  return `${ARC_TESTNET.blockExplorerUrl}/address/${address}`;
}

export function explorerTxUrl(hash) {
  return `${ARC_TESTNET.blockExplorerUrl}/tx/${hash}`;
}

export function normalizeBytes32Hex(value) {
  const clean = String(value || "")
    .trim()
    .replace(/^0x/i, "")
    .toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(clean)) {
    throw new Error("Expected a 32-byte hex string (64 hex characters).");
  }
  return `0x${clean}`;
}
