import {
  AllbridgeCoreSdk,
  Messenger,
  nodeRpcUrlsDefault,
} from "@allbridge/bridge-core-sdk";
import dotenv from "dotenv";
import { TronWeb } from "tronweb";

dotenv.config();

const SUN_PER_TRX = 1_000_000;

function getEnv(name, { required = true, defaultValue } = {}) {
  const value = process.env[name]?.trim();
  if (value) {
    return value;
  }
  if (defaultValue !== undefined) {
    return defaultValue;
  }
  if (required) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return undefined;
}

function normalizePrivateKey(privateKey) {
  if (!privateKey) {
    return undefined;
  }

  const normalized = privateKey.replace(/^0x/i, "");
  if (!/^[0-9a-fA-F]{64}$/.test(normalized)) {
    throw new Error("TRX_PRIVATE_KEY must be a 64-character hex private key");
  }
  return normalized;
}

function requirePositiveAmount(amount) {
  if (!/^\d+(\.\d+)?$/.test(amount) || Number(amount) <= 0) {
    throw new Error("TRANSFER_AMOUNT_USDT must be a positive decimal amount");
  }
}

function getChain(chains, symbol) {
  const chain = chains[symbol];
  if (!chain) {
    throw new Error(`Unsupported chain symbol: ${symbol}`);
  }
  return chain;
}

function getToken(chain, symbol) {
  const token = chain.tokens.find((tokenInfo) => tokenInfo.symbol === symbol);
  if (!token) {
    throw new Error(`Token ${symbol} was not found on chain ${chain.chainSymbol}`);
  }
  return token;
}

function getMessenger(name) {
  const messenger = Messenger[name];
  if (!messenger) {
    throw new Error(
      `Unsupported messenger: ${name}. Try one of: ${Object.keys(Messenger).join(", ")}`
    );
  }
  return messenger;
}

function summarizeRawTransaction(label, rawTransaction) {
  const contract = rawTransaction.raw_data?.contract?.[0];
  console.log(`${label} transaction built`, {
    txID: rawTransaction.txID,
    contractType: contract?.type,
    feeLimitTrx: rawTransaction.raw_data?.fee_limit
      ? rawTransaction.raw_data.fee_limit / SUN_PER_TRX
      : undefined,
  });
}

function buildTronWeb(providerUrl, privateKey) {
  return new TronWeb(providerUrl, providerUrl, providerUrl, privateKey);
}

async function signAndBroadcast({ label, rawTransaction, tronWeb }) {
  summarizeRawTransaction(label, rawTransaction);

  const signedTx = await tronWeb.trx.sign(rawTransaction);
  if (!signedTx.signature?.length) {
    throw new Error(`${label} transaction was not signed`);
  }

  const receipt = await tronWeb.trx.sendRawTransaction(signedTx);
  console.log(`${label} broadcast receipt`, receipt);

  if (receipt.result === false) {
    throw new Error(`${label} broadcast failed: ${JSON.stringify(receipt)}`);
  }

  return receipt;
}

async function main() {
  const execute = process.argv.includes("--execute");
  const privateKey = normalizePrivateKey(getEnv("TRX_PRIVATE_KEY", { required: false }));
  const providerUrl = getEnv("TRONWEB_PROVIDER_URL", {
    required: false,
    defaultValue: "https://api.trongrid.io",
  });
  const tronWeb = buildTronWeb(providerUrl, privateKey);

  if (execute && process.env.CONFIRM_MAINNET !== "I_UNDERSTAND") {
    throw new Error(
      "Mainnet execution is locked. Set CONFIRM_MAINNET=I_UNDERSTAND and pass --execute."
    );
  }
  if (execute && !privateKey) {
    throw new Error("TRX_PRIVATE_KEY is required when using --execute");
  }

  const derivedAddress = privateKey ? tronWeb.address.fromPrivateKey(privateKey) : undefined;
  const fromAddress = getEnv("TRX_ACCOUNT_ADDRESS", {
    required: false,
    defaultValue: derivedAddress,
  });
  const toAddress = getEnv("DESTINATION_ACCOUNT_ADDRESS");
  const amount = getEnv("TRANSFER_AMOUNT_USDT", { defaultValue: "100" });
  const destinationChainSymbol = getEnv("DESTINATION_CHAIN");
  const destinationTokenSymbol = getEnv("DESTINATION_TOKEN");
  const messengerName = getEnv("MESSENGER", { defaultValue: "ALLBRIDGE" });

  requirePositiveAmount(amount);

  if (derivedAddress && fromAddress !== derivedAddress) {
    throw new Error(
      `TRX_ACCOUNT_ADDRESS (${fromAddress}) does not match TRX_PRIVATE_KEY (${derivedAddress})`
    );
  }

  const sdk = new AllbridgeCoreSdk(nodeRpcUrlsDefault);
  const chains = await sdk.chainDetailsMap();

  const sourceChain = getChain(chains, "TRX");
  const sourceToken = getToken(sourceChain, "USDT");
  const destinationChain = getChain(chains, destinationChainSymbol);
  const destinationToken = getToken(destinationChain, destinationTokenSymbol);
  const messenger = getMessenger(messengerName);

  console.log("Bridge request", {
    fromAddress,
    source: `${sourceChain.chainSymbol}:${sourceToken.symbol}`,
    toAddress,
    destination: `${destinationChain.chainSymbol}:${destinationToken.symbol}`,
    amount,
    messenger: messengerName,
    mode: execute ? "execute" : "dry-run",
  });

  const allowanceOk = await sdk.bridge.checkAllowance({
    token: sourceToken,
    owner: fromAddress,
    amount,
  });

  if (!allowanceOk) {
    const approveTx = await sdk.bridge.rawTxBuilder.approve({
      token: sourceToken,
      owner: fromAddress,
    });

    if (execute) {
      await signAndBroadcast({
        label: "Approve",
        rawTransaction: approveTx,
        tronWeb,
      });
    } else {
      summarizeRawTransaction("Approve", approveTx);
    }
  } else {
    console.log("Approve transaction skipped; allowance is already sufficient.");
  }

  const sendTx = await sdk.bridge.rawTxBuilder.send({
    amount,
    fromAccountAddress: fromAddress,
    toAccountAddress: toAddress,
    sourceToken,
    destinationToken,
    messenger,
  });

  if (execute) {
    await signAndBroadcast({
      label: "Bridge send",
      rawTransaction: sendTx,
      tronWeb,
    });
  } else {
    summarizeRawTransaction("Bridge send", sendTx);
    console.log("Dry-run complete. Re-run with --execute after reviewing the request.");
  }
}

main()
  .then(() => {
    process.exit(0);
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
