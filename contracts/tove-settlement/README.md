# Tove Heritage Soroban Settlement Smart Contract

Automated royalty, platform fee, and digital certificate provenance contract for Stellar Testnet (`https://soroban-testnet.stellar.org`, passphrase `"Test SDF Network ; September 2015"`).

## Entrypoints
- `calculate_breakdown(artwork_price, is_primary_sale, seller, prior_collectors)` — Read-only / simulation breakdown returning:
  - Artist Royalty: `0%` (primary) / `5%` (`500 bps`, secondary)
  - Collector Royalty: `0%` (primary & first collector sale) / `1.00%` fixed for First Collector + progressive reduction (`-0.25%` tier step, `-0.15%` transfer decay, `0.10%` floor)
  - Platform Fee: `10%` (`1000 bps`)
  - Additive `subtotal_payment = artwork_price + artist_royalty + collector_royalty + platform_fee`
- `preview_settlement(...)` — Alias for simulation in Quotation & Pre-Payment previews
- `settle_order(...)` — Atomic Soroban token settlement & SEP-41 provenance ownership transfer

## Build & Deploy to Stellar Testnet
Once Rust (`wasm32-unknown-unknown`) and Stellar CLI are installed:

```bash
cd contracts/tove-settlement
stellar contract build
stellar contract test
stellar contract deploy \
  --wasm target/wasm32-unknown-unknown/release/tove_heritage_settlement.wasm \
  --source <YOUR_TESTNET_SECRET_OR_ALIAS> \
  --network testnet
```

Then copy the resulting `C...` Contract ID into `backend/.env`:
```env
SOROBAN_SETTLEMENT_CONTRACT_ID="C..."
```
