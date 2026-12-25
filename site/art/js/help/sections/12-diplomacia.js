(function (G) {
  const HF = G.HF = G.HF || {};
  HF.HELP_SECTIONS = HF.HELP_SECTIONS || [];
  HF.HELP_SECTIONS.push({
    id: 'diplomacia',
    titleKey: 'HELP_12_TITLE',
    icon: '🕊️',
    category: 'avanzado',
    order: 12,
    tags: ['diplomacia', 'pacto sagrado', 'NAP', 'tratado', 'comercio', 'préstamo', 'confianza', 'reputación'],
    blocks: [
      { type: 'h3', key: 'HELP_12_H3_1' },
      { type: 'p', key: 'HELP_12_P_1' },
      { type: 'h3', key: 'HELP_12_H3_2' },
      { type: 'p', key: 'HELP_12_P_2' },
      { type: 'ul', items: ['HELP_12_LI_1', 'HELP_12_LI_2', 'HELP_12_LI_3', 'HELP_12_LI_4'] },
      { type: 'h3', key: 'HELP_12_H3_3' },
      { type: 'p', key: 'HELP_12_P_3' },
      { type: 'ul', items: ['HELP_12_LI_5', 'HELP_12_LI_6', 'HELP_12_LI_7'] },
      { type: 'h3', key: 'HELP_12_H3_4' },
      { type: 'p', key: 'HELP_12_P_4' },
      { type: 'ul', items: ['HELP_12_LI_8', 'HELP_12_LI_9', 'HELP_12_LI_10', 'HELP_12_LI_11', 'HELP_12_LI_12'] }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);