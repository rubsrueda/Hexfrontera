(function (G) {
  const HF = G.HF = G.HF || {};
  HF.HELP_SECTIONS = HF.HELP_SECTIONS || [];
  HF.HELP_SECTIONS.push({
    id: 'estaciones',
    titleKey: 'HELP_09_TITLE',
    icon: '🌤️',
    category: 'entorno',
    order: 9,
    tags: ['estaciones', 'primavera', 'verano', 'otoño', 'invierno', 'clima', 'río congelado', 'trigo'],
    blocks: [
      { type: 'h3', key: 'HELP_09_H3_1' },
      { type: 'p', key: 'HELP_09_P_1' },
      { type: 'h3', key: 'HELP_09_H3_2' },
      { type: 'ul', items: ['HELP_09_LI_1', 'HELP_09_LI_2', 'HELP_09_LI_3', 'HELP_09_LI_4'] },
      { type: 'h3', key: 'HELP_09_H3_3' },
      { type: 'ul', items: ['HELP_09_LI_5', 'HELP_09_LI_6'] }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);