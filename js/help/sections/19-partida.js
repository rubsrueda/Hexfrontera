(function (G) {
  const HF = G.HF = G.HF || {};
  HF.HELP_SECTIONS = HF.HELP_SECTIONS || [];
  HF.HELP_SECTIONS.push({
    id: 'partida',
    titleKey: 'HELP_19_TITLE',
    icon: '▶️',
    category: 'fundamentos',
    order: 19,
    tags: ['empezar', 'nueva partida', 'campaña', 'desafío diario', 'escaramuza', 'mapa', 'semilla', 'configuración'],
    blocks: [
      { type: 'h3', key: 'HELP_19_H3_1' },
      { type: 'h3', key: 'HELP_19_H3_2' },
      { type: 'p', key: 'HELP_19_P_1' },
      { type: 'ul', items: ['HELP_19_LI_1', 'HELP_19_LI_2', 'HELP_19_LI_3', 'HELP_19_LI_4', 'HELP_19_LI_5'] },
      { type: 'p', key: 'HELP_19_P_2', class: 'dim small' },
      { type: 'h3', key: 'HELP_19_H3_3' },
      { type: 'p', key: 'HELP_19_P_3' },
      { type: 'ul', items: ['HELP_19_LI_6', 'HELP_19_LI_7', 'HELP_19_LI_8', 'HELP_19_LI_9', 'HELP_19_LI_10', 'HELP_19_LI_11'] },
      { type: 'h3', key: 'HELP_19_H3_4' },
      { type: 'p', key: 'HELP_19_P_4' },
      { type: 'ul', items: ['HELP_19_LI_12', 'HELP_19_LI_13', 'HELP_19_LI_14', 'HELP_19_LI_15'] },
      { type: 'h3', key: 'HELP_19_H3_5' },
      { type: 'p', key: 'HELP_19_P_5' },
      { type: 'h3', key: 'HELP_19_H3_6' },
      { type: 'p', key: 'HELP_19_P_6' }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);