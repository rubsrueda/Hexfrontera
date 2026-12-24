(function (G) {
  const HF = G.HF = G.HF || {};
  HF.HELP_SECTIONS = HF.HELP_SECTIONS || [];
  HF.HELP_SECTIONS.push({
    id: 'comercio',
    titleKey: 'HELP_11_TITLE',
    icon: '🛶',
    category: 'economia',
    order: 11,
    tags: ['comercio', 'ruta', 'caravana', 'convoy', 'oro', 'comercial', 'bloqueo', 'saqueo'],
    blocks: [
      { type: 'h3', key: 'HELP_11_H3_1' },
      { type: 'p', key: 'HELP_11_P_1' },
      { type: 'ul', items: ['HELP_11_LI_1', 'HELP_11_LI_2', 'HELP_11_LI_3', 'HELP_11_LI_4'] },
      { type: 'h3', key: 'HELP_11_H3_2' },
      { type: 'ul', items: ['HELP_11_LI_5', 'HELP_11_LI_6'] },
      { type: 'h3', key: 'HELP_11_H3_3' },
      { type: 'ul', items: ['HELP_11_LI_7', 'HELP_11_LI_8'] }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);