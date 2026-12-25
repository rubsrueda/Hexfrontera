(function (G) {
  const HF = G.HF = G.HF || {};
  HF.HELP_SECTIONS = HF.HELP_SECTIONS || [];
  HF.HELP_SECTIONS.push({
    id: 'asentamientos',
    titleKey: 'HELP_03_TITLE',
    icon: '🏘️',
    category: 'economia',
    order: 3,
    tags: ['campamento', 'pueblo', 'ciudad', 'bastión', 'camino', 'edificios', 'asentamientos', 'construir'],
    blocks: [
      { type: 'h3', key: 'HELP_03_H3_1' },
      { type: 'p', key: 'HELP_03_P_1' },
      { type: 'ul', items: ['HELP_03_LI_1', 'HELP_03_LI_2', 'HELP_03_LI_3', 'HELP_03_LI_4', 'HELP_03_LI_5', 'HELP_03_LI_6'] },
      { type: 'h3', key: 'HELP_03_H3_2' },
      { type: 'ul', items: ['HELP_03_LI_7', 'HELP_03_LI_8', 'HELP_03_LI_9', 'HELP_03_LI_10'] },
      { type: 'h3', key: 'HELP_03_H3_3' },
      { type: 'p', key: 'HELP_03_P_2' },
      { type: 'p', key: 'HELP_03_P_3', class: 'dim small' }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);