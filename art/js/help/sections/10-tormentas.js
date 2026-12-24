(function (G) {
  const HF = G.HF = G.HF || {};
  HF.HELP_SECTIONS = HF.HELP_SECTIONS || [];
  HF.HELP_SECTIONS.push({
    id: 'tormentas',
    titleKey: 'HELP_10_TITLE',
    icon: '⛈️',
    category: 'entorno',
    order: 10,
    tags: ['tormenta', 'mar', 'barco', 'peligro', 'ambiental', 'hundir', 'costa'],
    blocks: [
      { type: 'h3', key: 'HELP_10_H3_1' },
      { type: 'p', key: 'HELP_10_P_1' },
      { type: 'ul', items: ['HELP_10_LI_1', 'HELP_10_LI_2', 'HELP_10_LI_3', 'HELP_10_LI_4', 'HELP_10_LI_5', 'HELP_10_LI_6', 'HELP_10_LI_7'] },
      { type: 'h3', key: 'HELP_10_H3_2' },
      { type: 'ul', items: ['HELP_10_LI_8', 'HELP_10_LI_9'] }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);