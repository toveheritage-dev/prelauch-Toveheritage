#![no_std]

use soroban_sdk::{
    contract, contractimpl, contracttype, symbol_short, token, Address, Env, String, Vec,
};

const BPS_DENOMINATOR: i128 = 10_000;
const PLATFORM_FEE_BPS: u32 = 1_000; // 10.00%
const ARTIST_PRIMARY_ROYALTY_BPS: u32 = 0; // 0.00% on primary (Artist receives 100% of artwork price)
const ARTIST_SECONDARY_ROYALTY_BPS: u32 = 500; // 5.00% on secondary sales
const FIRST_COLLECTOR_BPS: u32 = 100; // 1.00% fixed perpetual rate for Collector #1
const COLLECTOR_TIER_STEP_BPS: u32 = 25; // -0.25% per subsequent entry tier
const COLLECTOR_DECAY_STEP_BPS: u32 = 15; // -0.15% progressive reduction per subsequent transfer
const COLLECTOR_MIN_BPS: u32 = 10; // 0.10% minimum collector royalty floor

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriorCollectorEntry {
    pub recipient: Address,
    pub position: u32,
    pub base_bps: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CollectorPayoutSplit {
    pub recipient: Address,
    pub position: u32,
    pub effective_bps: u32,
    pub amount: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SettlementBreakdown {
    pub artwork_price: i128,
    pub is_primary_sale: bool,
    pub artist_royalty_bps: u32,
    pub artist_royalty_amount: i128,
    pub collector_royalty_bps: u32,
    pub collector_royalty_amount: i128,
    pub platform_fee_bps: u32,
    pub platform_fee_amount: i128,
    pub subtotal_payment: i128,
    pub seller_amount: i128,
    pub seller_split_bps: u32,
    pub gallery_split_bps: u32,
    pub net_seller_amount: i128,
    pub net_gallery_amount: i128,
    pub next_collector_position: u32,
    pub next_collector_bps: u32,
    pub collector_splits: Vec<CollectorPayoutSplit>,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    PlatformTreasury,
    CertificateHolder(String),
}

fn bps_amount(principal: i128, bps: u32) -> i128 {
    principal
        .checked_mul(bps as i128)
        .expect("amount overflow")
        / BPS_DENOMINATOR
}

fn collector_starting_bps(position: u32) -> u32 {
    if position <= 1 {
        return FIRST_COLLECTOR_BPS;
    }
    let step_reduction = position.saturating_sub(1).saturating_mul(COLLECTOR_TIER_STEP_BPS);
    FIRST_COLLECTOR_BPS
        .saturating_sub(step_reduction)
        .max(COLLECTOR_MIN_BPS)
}

fn collector_effective_bps(position: u32, base_bps: u32, next_buyer_position: u32) -> u32 {
    let effective_base = if base_bps > 0 {
        base_bps
    } else {
        FIRST_COLLECTOR_BPS
    };

    if position <= 1 {
        return effective_base;
    }

    let starting = collector_starting_bps(position);
    let transfers_after_sale = next_buyer_position.saturating_sub(position.saturating_add(2));
    let decay = transfers_after_sale.saturating_mul(COLLECTOR_DECAY_STEP_BPS);
    starting.saturating_sub(decay).max(COLLECTOR_MIN_BPS)
}

#[contract]
pub struct ToveSettlementContract;

#[contractimpl]
impl ToveSettlementContract {
    pub fn initialize(env: Env, platform_treasury: Address) {
        env.storage()
            .instance()
            .set(&DataKey::PlatformTreasury, &platform_treasury);
    }

    /// Read-only / simulation entrypoint calculating additive breakdown for Artwork Price.
    /// Buyer pays: Artwork Price + Artist Royalty + Collector Royalty + Platform Fee (+ network Gas Fee).
    /// Seller receives 100% of `artwork_price`.
    pub fn calculate_breakdown(
        env: Env,
        artwork_price: i128,
        is_primary_sale: bool,
        seller: Address,
        prior_collectors: Vec<PriorCollectorEntry>,
    ) -> SettlementBreakdown {
        assert!(artwork_price > 0, "artwork_price must be positive");

        let artist_royalty_bps = if is_primary_sale {
            ARTIST_PRIMARY_ROYALTY_BPS
        } else {
            ARTIST_SECONDARY_ROYALTY_BPS
        };
        let artist_royalty_amount = bps_amount(artwork_price, artist_royalty_bps);

        let platform_fee_bps = PLATFORM_FEE_BPS;
        let platform_fee_amount = bps_amount(artwork_price, platform_fee_bps);

        let mut highest_position: u32 = 0;
        for entry in prior_collectors.iter() {
            if entry.position > highest_position {
                highest_position = entry.position;
            }
        }
        let next_collector_position = if is_primary_sale {
            1
        } else {
            highest_position.saturating_add(1).max(2)
        };
        let next_collector_bps = collector_starting_bps(next_collector_position);

        let mut collector_splits: Vec<CollectorPayoutSplit> = Vec::new(&env);
        let mut total_collector_bps: u32 = 0;
        let mut total_collector_amount: i128 = 0;

        if !is_primary_sale {
            for entry in prior_collectors.iter() {
                if entry.position == 0 || entry.recipient == seller {
                    continue;
                }
                let eff_bps =
                    collector_effective_bps(entry.position, entry.base_bps, next_collector_position);
                let split_amount = bps_amount(artwork_price, eff_bps);
                total_collector_bps = total_collector_bps.saturating_add(eff_bps);
                total_collector_amount = total_collector_amount
                    .checked_add(split_amount)
                    .expect("collector royalty overflow");

                collector_splits.push_back(CollectorPayoutSplit {
                    recipient: entry.recipient,
                    position: entry.position,
                    effective_bps: eff_bps,
                    amount: split_amount,
                });
            }
        }

        let subtotal_payment = artwork_price
            .checked_add(artist_royalty_amount)
            .and_then(|v| v.checked_add(total_collector_amount))
            .and_then(|v| v.checked_add(platform_fee_amount))
            .expect("total payment overflow");

        SettlementBreakdown {
            artwork_price,
            is_primary_sale,
            artist_royalty_bps,
            artist_royalty_amount,
            collector_royalty_bps: total_collector_bps,
            collector_royalty_amount: total_collector_amount,
            platform_fee_bps,
            platform_fee_amount,
            subtotal_payment,
            seller_amount: artwork_price,
            seller_split_bps: 10_000,
            gallery_split_bps: 0,
            net_seller_amount: artwork_price,
            net_gallery_amount: 0,
            next_collector_position,
            next_collector_bps,
            collector_splits,
        }
    }

    pub fn calculate_collab_breakdown(
        env: Env,
        artwork_price: i128,
        is_primary_sale: bool,
        seller: Address,
        prior_collectors: Vec<PriorCollectorEntry>,
        seller_split_bps: u32,
        gallery_split_bps: u32,
    ) -> SettlementBreakdown {
        assert!(
            seller_split_bps.saturating_add(gallery_split_bps) == 10_000,
            "seller_split_bps + gallery_split_bps must equal 10000"
        );
        let mut bd = Self::calculate_breakdown(
            env,
            artwork_price,
            is_primary_sale,
            seller,
            prior_collectors,
        );
        let net_seller = bps_amount(artwork_price, seller_split_bps);
        let net_gallery = artwork_price
            .checked_sub(net_seller)
            .expect("gallery split underflow");
        bd.seller_split_bps = seller_split_bps;
        bd.gallery_split_bps = gallery_split_bps;
        bd.net_seller_amount = net_seller;
        bd.net_gallery_amount = net_gallery;
        bd
    }

    pub fn preview_settlement(
        env: Env,
        artwork_price: i128,
        is_primary_sale: bool,
        seller: Address,
        prior_collectors: Vec<PriorCollectorEntry>,
    ) -> SettlementBreakdown {
        Self::calculate_breakdown(env, artwork_price, is_primary_sale, seller, prior_collectors)
    }

    /// Atomic on-chain settlement: transfers Seller share, Artist Royalty, Prior Collector Royalties,
    /// and Platform Fee in one Soroban SAC token invocation and updates SEP-41 provenance ownership.
    pub fn settle_order(
        env: Env,
        token_contract: Address,
        artwork_id: String,
        artwork_price: i128,
        is_primary_sale: bool,
        buyer: Address,
        seller: Address,
        original_artist: Address,
        platform_treasury: Address,
        prior_collectors: Vec<PriorCollectorEntry>,
    ) -> SettlementBreakdown {
        buyer.require_auth();

        let breakdown = Self::calculate_breakdown(
            env.clone(),
            artwork_price,
            is_primary_sale,
            seller.clone(),
            prior_collectors,
        );

        let token_client = token::Client::new(&env, &token_contract);

        if breakdown.seller_amount > 0 {
            token_client.transfer(&buyer, &seller, &breakdown.seller_amount);
        }
        if breakdown.artist_royalty_amount > 0 {
            token_client.transfer(&buyer, &original_artist, &breakdown.artist_royalty_amount);
        }
        for split in breakdown.collector_splits.iter() {
            if split.amount > 0 {
                token_client.transfer(&buyer, &split.recipient, &split.amount);
            }
        }
        if breakdown.platform_fee_amount > 0 {
            token_client.transfer(&buyer, &platform_treasury, &breakdown.platform_fee_amount);
        }

        env.storage().persistent().set(
            &DataKey::CertificateHolder(artwork_id.clone()),
            &buyer,
        );

        env.events().publish(
            (symbol_short!("COA_XFER"), artwork_id),
            (buyer, breakdown.subtotal_payment, breakdown.next_collector_position),
        );

        breakdown
    }

    pub fn owner_of(env: Env, artwork_id: String) -> Option<Address> {
        env.storage()
            .persistent()
            .get(&DataKey::CertificateHolder(artwork_id))
    }
}

#[cfg(test)]
mod test;
