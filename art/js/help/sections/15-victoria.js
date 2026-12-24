(function (G) {
  const HF = G.HF = G.HF || {};
  HF.HELP_SECTIONS = HF.HELP_SECTIONS || [];
  HF.HELP_SECTIONS.push({
    id: 'victoria',
    titleKey: 'HELP_15_TITLE',
    icon: '👑',
    category: 'avanzado',
    order: 15,
    tags: ['victoria', 'ganar', 'condición', 'conquista', 'supervivencia', 'oro', 'hegemonía', 'maravilla'],
    blocks: [
      { type: 'h3', key: 'HELP_15_H3_1' },
      { type: 'p', key: 'HELP_15_P_1' },
      { type: 'h3', key: 'HELP_15_H3_2' },
      { type: 'table', thead: ['HELP_15_TH_1', 'HELP_15_TH_2'],
        rows: [
          ['HELP_15_T1_1', 'HELP_15_T1_2'],
          ['HELP_15_T2_1', 'HELP_15_T2_2'],
          ['HELP_15_T3_1', 'HELP_15_T3_2'],
          ['HELP_15_T4_1', 'HELP_15_T4_2'],
          ['HELP_15_T5_1', 'HELP_15_T5_2'],
          ['HELP_15_T6_1', 'HELP_15_T6_2'],
          ['HELP_15_T7_1', 'HELP_15_T7_2'],
          ['HELP_15_T8_1', 'HELP_15_T8_2']
        ]
      },
      { type: 'h3', key: 'HELP_15_H3_3' },
      { type: 'p', key: 'HELP_15_P_2' },
      { type: 'h3', key: 'HELP_15_H3_4' },
      { type: 'p', key: 'HELP_15_P_3' }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);