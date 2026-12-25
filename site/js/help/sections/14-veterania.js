(function (G) {
  const HF = G.HF = G.HF || {};
  HF.HELP_SECTIONS = HF.HELP_SECTIONS || [];
  HF.HELP_SECTIONS.push({
    id: 'veterania',
    titleKey: 'HELP_14_TITLE',
    icon: '🎖️',
    category: 'combate',
    order: 14,
    tags: ['veteranía', 'experiencia', 'XP', 'bono', 'ataque', 'defensa', 'movimiento', 'unidad veterana'],
    blocks: [
      { type: 'h3', key: 'HELP_14_H3_1' },
      { type: 'p', key: 'HELP_14_P_1' },
      { type: 'h3', key: 'HELP_14_H3_2' },
      { type: 'p', key: 'HELP_14_P_2' },
      { type: 'ul', items: ['HELP_14_LI_1', 'HELP_14_LI_2', 'HELP_14_LI_3', 'HELP_14_LI_4', 'HELP_14_LI_5'] },
      { type: 'h3', key: 'HELP_14_H3_3' },
      { type: 'ul', items: ['HELP_14_LI_6', 'HELP_14_LI_7', 'HELP_14_LI_8'] },
      { type: 'h3', key: 'HELP_14_H3_4' },
      { type: 'ul', items: ['HELP_14_LI_9'] },
      { type: 'p', key: 'HELP_14_P_3', class: 'dim small' }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);