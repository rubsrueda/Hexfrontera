(function (G) {
  const HF = G.HF = G.HF || {};
  HF.HELP_SECTIONS = HF.HELP_SECTIONS || [];
  HF.HELP_SECTIONS.push({
    id: 'recursos',
    titleKey: 'HELP_02_TITLE',
    icon: '💰',
    category: 'economia',
    order: 2,
    tags: ['oro', 'comida', 'madera', 'recursos', 'economía', 'ingresos', 'producción'],
    blocks: [
      { type: 'h3', key: 'HELP_02_H3_1' },
      { type: 'ul', items: ['HELP_02_LI_1', 'HELP_02_LI_2', 'HELP_02_LI_3'] },
      { type: 'h3', key: 'HELP_02_H3_2' },
      { type: 'p', key: 'HELP_02_P_1' },
      { type: 'ul', items: ['HELP_02_LI_4', 'HELP_02_LI_5', 'HELP_02_LI_6', 'HELP_02_LI_7'] },
      { type: 'h3', key: 'HELP_02_H3_3' },
      { type: 'table', thead: ['HELP_02_TH_1', 'HELP_02_TH_2', 'HELP_02_TH_3', 'HELP_02_TH_4'],
        rows: [
          ['HELP_02_T1_1', 'HELP_02_T1_2', 'HELP_02_T1_3', 'HELP_02_T1_4'],
          ['HELP_02_T2_1', 'HELP_02_T2_2', 'HELP_02_T2_3', 'HELP_02_T2_4'],
          ['HELP_02_T3_1', 'HELP_02_T3_2', 'HELP_02_T3_3', 'HELP_02_T3_4'],
          ['HELP_02_T4_1', 'HELP_02_T4_2', 'HELP_02_T4_3', 'HELP_02_T4_4']
        ]
      },
      { type: 'p', key: 'HELP_02_P_2', class: 'dim small' }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);