(function (G) {
  const HF = G.HF = G.HF || {};
  HF.HELP_SECTIONS = HF.HELP_SECTIONS || [];
  HF.HELP_SECTIONS.push({
    id: 'suministro',
    titleKey: 'HELP_04_TITLE',
    icon: '🔗',
    category: 'logistica',
    order: 4,
    tags: ['suministro', 'provincia', 'aislado', 'isolado', 'línea de suministro', 'corte', 'logística'],
    blocks: [
      { type: 'h3', key: 'HELP_04_H3_1' },
      { type: 'p', key: 'HELP_04_P_1' },
      { type: 'h3', key: 'HELP_04_H3_2' },
      { type: 'p', key: 'HELP_04_P_2' },
      { type: 'ul', items: ['HELP_04_LI_1', 'HELP_04_LI_2', 'HELP_04_LI_3'] },
      { type: 'h3', key: 'HELP_04_H3_3' },
      { type: 'p', key: 'HELP_04_P_3' },
      { type: 'h3', key: 'HELP_04_H3_4' },
      { type: 'p', key: 'HELP_04_P_4' },
      { type: 'p', key: 'HELP_04_P_5', class: 'dim small' }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);