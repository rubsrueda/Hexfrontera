(function (G) {
  const HF = G.HF = G.HF || {};
  HF.HELP_SECTIONS = HF.HELP_SECTIONS || [];
  HF.HELP_SECTIONS.push({
    id: 'fundamentos',
    titleKey: 'HELP_01_TITLE',
    icon: '🎯',
    category: 'fundamentos',
    order: 1,
    tags: ['fundamentos', 'objetivo', 'turnos', 'hexágono', 'cómo jugar'],
    blocks: [
      { type: 'h3', key: 'HELP_01_H3_1' },
      { type: 'p', key: 'HELP_01_P_1' },
      { type: 'h3', key: 'HELP_01_H3_2' },
      { type: 'ul', items: ['HELP_01_LI_1', 'HELP_01_LI_2', 'HELP_01_LI_3', 'HELP_01_LI_4'] },
      { type: 'h3', key: 'HELP_01_H3_3' },
      { type: 'ul', items: ['HELP_01_LI_5', 'HELP_01_LI_6', 'HELP_01_LI_7', 'HELP_01_LI_8', 'HELP_01_LI_9', 'HELP_01_LI_10'] },
      { type: 'p', key: 'HELP_01_P_2', class: 'dim small' }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);