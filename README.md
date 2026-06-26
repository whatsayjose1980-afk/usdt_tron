# Allbridge Tron USDT Bridge Tool

This replaces the unsafe manual `USDT.transfer(...)` flow with the official Allbridge Core SDK transaction builder.

The script:

- checks whether the bridge allowance is already sufficient;
- builds and optionally broadcasts the approval transaction;
- builds and optionally broadcasts the actual bridge send transaction;
- never freezes or delegates TRX;
- defaults to dry-run mode.

## Setup

```bash
cd tools/allbridge-tron
npm install
copy .env.example .env
```

Fill in `.env`.

For a dry-run, `TRX_ACCOUNT_ADDRESS` is enough. For execution, set `TRX_PRIVATE_KEY` too.

`DESTINATION_ACCOUNT_ADDRESS` must be an address on `DESTINATION_CHAIN`, not a reference-only address.

## Dry-run

```bash
npm run bridge:dry-run
```

## Execute on mainnet

Set this exact confirmation value:

```env
CONFIRM_MAINNET=I_UNDERSTAND
```

Then run:

```bash
npm run bridge:execute
```
