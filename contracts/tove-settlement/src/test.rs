use super::*;
use soroban_sdk::{testutils::Address as _, Env, Vec};

#[test]
fn primary_sale_charges_10pct_platform_and_zero_royalties() {
    let env = Env::default();
    let contract_id = env.register(ToveSettlementContract, ());
    let client = ToveSettlementContractClient::new(&env, &contract_id);

    let seller = Address::generate(&env);
    let priors: Vec<PriorCollectorEntry> = Vec::new(&env);

    // 1000 XLM in stroops = 10_000_000_000
    let artwork_price: i128 = 10_000_000_000;
    let res = client.calculate_breakdown(&artwork_price, &true, &seller, &priors);

    assert_eq!(res.artist_royalty_bps, 0);
    assert_eq!(res.artist_royalty_amount, 0);
    assert_eq!(res.collector_royalty_bps, 0);
    assert_eq!(res.collector_royalty_amount, 0);
    assert_eq!(res.platform_fee_bps, 1_000);
    assert_eq!(res.platform_fee_amount, 1_000_000_000);
    assert_eq!(res.subtotal_payment, 11_000_000_000);
    assert_eq!(res.seller_amount, artwork_price);
    assert_eq!(res.next_collector_position, 1);
    assert_eq!(res.next_collector_bps, 100);
}

#[test]
fn secondary_resale_adds_artist_and_progressive_collector_royalties() {
    let env = Env::default();
    let contract_id = env.register(ToveSettlementContract, ());
    let client = ToveSettlementContractClient::new(&env, &contract_id);

    let col1 = Address::generate(&env);
    let col2 = Address::generate(&env);

    let mut priors: Vec<PriorCollectorEntry> = Vec::new(&env);
    priors.push_back(PriorCollectorEntry {
        recipient: col1.clone(),
        position: 1,
        base_bps: 100,
    });
    priors.push_back(PriorCollectorEntry {
        recipient: col2.clone(),
        position: 2,
        base_bps: 100,
    });

    // Resale by Collector #2 -> Buyer becomes Collector #3; pays Artist 5% + Col #1 1% + Platform 10%
    let artwork_price: i128 = 10_000_000_000;
    let res = client.preview_settlement(&artwork_price, &false, &col2, &priors);

    assert_eq!(res.artist_royalty_bps, 500);
    assert_eq!(res.artist_royalty_amount, 500_000_000);
    assert_eq!(res.collector_royalty_bps, 100);
    assert_eq!(res.collector_royalty_amount, 100_000_000);
    assert_eq!(res.platform_fee_bps, 1_000);
    assert_eq!(res.platform_fee_amount, 1_000_000_000);
    assert_eq!(res.subtotal_payment, 11_600_000_000);
    assert_eq!(res.next_collector_position, 3);
    assert_eq!(res.collector_splits.len(), 1);
}

#[test]
fn gallery_collaboration_splits_seller_net_proceeds_cleanly() {
    let env = Env::default();
    let contract_id = env.register(ToveSettlementContract, ());
    let client = ToveSettlementContractClient::new(&env, &contract_id);

    let seller = Address::generate(&env);
    let priors: Vec<PriorCollectorEntry> = Vec::new(&env);

    let artwork_price: i128 = 10_000_000_000;
    let res = client.calculate_collab_breakdown(
        &artwork_price,
        &true,
        &seller,
        &priors,
        &7_000,
        &3_000,
    );

    assert_eq!(res.seller_split_bps, 7_000);
    assert_eq!(res.gallery_split_bps, 3_000);
    assert_eq!(res.net_seller_amount, 7_000_000_000);
    assert_eq!(res.net_gallery_amount, 3_000_000_000);
    assert_eq!(res.subtotal_payment, 11_000_000_000);
}
