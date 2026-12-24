(function (G) {
  const HF = G.HF = G.HF || {};
  HF.HELP_SECTIONS = HF.HELP_SECTIONS || [];
  HF.HELP_SECTIONS.push({
    id: 'unidades',
    titleKey: 'HELP_06_TITLE',
    icon: '🪖',
    category: 'combate',
    order: 6,
    tags: ['unidad', 'reclutar', 'movimiento', 'infantería', 'arquero', 'caballería', 'asedio', 'barco', 'ingeniero'],
    blocks: [
      { type: 'h3', key: 'HELP_06_H3_1' },
      { type: 'table', thead: ['HELP_06_TH_1', 'HELP_06_TH_2', 'HELP_06_TH_3', 'HELP_06_TH_4', 'HELP_06_TH_5', 'HELP_06_TH_6', 'HELP_06_TH_7'],
        rows: [
          ['HELP_06_T1_1', 'HELP_06_T1_2', 'HELP_06_T1_3', 'HELP_06_T1_4', 'HELP_06_T1_5', 'HELP_06_T1_6', 'HELP_06_T1_7'],
          ['HELP_06_T2_1', 'HELP_06_T2_2', 'HELP_06_T2_3', 'HELP_06_T2_4', 'HELP_06_T2_5', 'HELP_06_T2_6', 'HELP_06_T2_7'],
          ['HELP_06_T3_1', 'HELP_06_T3_2', 'HELP_06_T3_3', 'HELP_06_T3_4', 'HELP_06_T3_5', 'HELP_06_T3_6', 'HELP_06_T3_7'],
          ['HELP_06_T4_1', 'HELP_06_T4_2', 'HELP_06_T4_3', 'HELP_06_T4_4', 'HELP_06_T4_5', 'HELP_06_T4_6', 'HELP_06_T4_7'],
          ['HELP_06_T5_1', 'HELP_06_T5_2', 'HELP_06_T5_3', 'HELP_06_T5_4', 'HELP_06_T5_5', 'HELP_06_T5_6', 'HELP_06_T5_7'],
          ['HELP_06_T6_1', 'HELP_06_T6_2', 'HELP_06_T6_3', 'HELP_06_T6_4', 'HELP_06_T6_5', 'HELP_06_T6_6', 'HELP_06_T6_7'],
          ['HELP_06_T7_1', 'HELP_06_T7_2', 'HELP_06_T7_3', 'HELP_06_T7_4', 'HELP_06_T7_5', 'HELP_06_T7_6', 'HELP_06_T7_7']
        ]
      },
      { type: 'h3', key: 'HELP_06_H3_2' },
      { type: 'ul', items: ['HELP_06_LI_1', 'HELP_06_LI_2', 'HELP_06_LI_3', 'HELP_06_LI_4', 'HELP_06_LI_5'] },
      { type: 'h3', key: 'HELP_06_H3_3' },
      { type: 'ul', items: ['HELP_06_LI_6', 'HELP_06_LI_7', 'HELP_06_LI_8', 'HELP_06_LI_9', 'HELP_06_LI_10', 'HELP_06_LI_11', 'HELP_06_LI_12'] },
      { type: 'p', key: 'HELP_06_P_1', class: 'dim small' }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);