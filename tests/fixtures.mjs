export function protocol(slug, fields = {}) {
  return { slug, name: slug, category: 'Lending', chains: ['Base'], tvl_usd: 20_000_000,
    change_7d: null, mcap_usd: null, listed_at: null, gecko_id: null, symbol: null, ...fields };
}

export function anchors(count, dated = count) {
  return Array.from({ length: count }, (_, i) => {
    const tvl = 10_000_000 + i * 1_000_000;
    return protocol('anchor-' + i, { tvl_usd: tvl, mcap_usd: 2 * tvl,
      listed_at: i < dated ? '2026-01-' + String(i + 1).padStart(2, '0') : null });
  });
}

export function snapshot(protocols = [], watchlist = []) {
  return { as_of: '2026-11-14', source: 'Regression fixture', floor_usd: 50_000_000, protocols, watchlist };
}
