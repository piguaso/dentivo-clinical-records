'use strict';

(function exposeClinicalConfig(root, factory) {
  const config = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = config;
  if (root) root.clinicalConfig = config;
})(typeof window !== 'undefined' ? window : null, () => {
  const profileFields = [
    { key: 'sexo', label: 'Sexo', type: 'select', options: ['Masculino', 'Femenino', 'Otro'] },
    { key: 'ocupacion', label: 'Ocupación' },
    { key: 'referencia', label: 'Referencia' },
    { key: 'fechaInicioTratamiento', label: 'Fecha de inicio de tratamiento', type: 'date' },
    { key: 'fechaEstimadaTermino', label: 'Fecha estimada de término', type: 'date' },
    { key: 'tipoConsulta', label: 'Tipo de consulta', type: 'select', options: ['Emergencia', 'Revisión', 'Lesión caries', 'Limpieza', 'Puente', 'Prostodoncia', 'Extracción', 'Amalgamas', 'Otro'] },
    { key: 'medicoTratante', label: 'Nombre del médico tratante' },
    { key: 'telefonoMedico', label: 'Teléfono del médico tratante', type: 'tel' },
    { key: 'contactoEmergencia', label: 'Contacto de emergencia (nombre)' },
    { key: 'telefonoEmergencia', label: 'Teléfono de emergencia', type: 'tel' },
  ];
  const vitalFields = [
    { key: 'pesoKg', label: 'Peso (kg)', type: 'number', placeholder: 'kg', min: '1', max: '300', step: '0.1' },
    { key: 'tensionArterial', label: 'Tensión arterial (mmHg)', placeholder: '120/80' },
    { key: 'frecuenciaCardiaca', label: 'Frecuencia cardíaca (lpm)', type: 'number' },
    { key: 'saturacionOxigeno', label: 'Saturación O₂ (%)', type: 'number' },
    { key: 'glucemiaCapilar', label: 'Glucemia capilar (mg/dL, opcional)', type: 'number' },
    { key: 'asa', label: 'Clasificación de riesgo sistémico ASA', type: 'select', options: ['ASA I', 'ASA II', 'ASA III', 'ASA IV'] },
  ];
  const riskGroups = [
    { title: 'Cardiovasculares y hemodinámicos', fields: [
      ['hipertension', 'Hipertensión arterial', 'Confirmar control de la presión y valorar riesgo cardiovascular antes del procedimiento.'],
      ['cardiopatiaIsquemica', 'Cardiopatía isquémica o infarto reciente (<6 meses)', 'Requiere valoración médica previa; individualizar atención electiva y anestesia.'],
      ['arritmias', 'Arritmias', 'Valorar estabilidad, medicamentos e interacciones; confirmar necesidad de interconsulta.'],
      ['marcapasos', 'Marcapasos o desfibrilador', 'Verificar dispositivo y precauciones clínicas antes de procedimientos.'],
      ['valvulaProtesica', 'Válvula cardíaca protésica', 'Valorar profilaxis antibiótica únicamente según indicación clínica y guías aplicables.'],
      ['fiebreReumatica', 'Antecedente de fiebre reumática', 'Revisar secuelas cardíacas, valorar profilaxis según guías AHA vigentes y extremar precauciones con vasoconstrictores como epinefrina.'],
      ['endocarditis', 'Antecedente de endocarditis infecciosa', 'Valorar profilaxis antibiótica según guías AHA vigentes y precaución/limitación individualizada de vasoconstrictores como epinefrina.'],
    ] },
    { title: 'Coagulación y terapia antitrombótica', fields: [
      ['coagulacion', 'Problema de coagulación o propensión hemorrágica', 'Valorar riesgo hemorrágico y solicitar interconsulta cuando proceda.'],
      ['hemofilia', 'Hemofilia', 'Coordinar manejo hemostático con el equipo médico antes de procedimientos invasivos.'],
      ['anticoagulantes', 'Anticoagulantes (warfarina/INR, rivaroxabán, apixabán, dabigatrán u otros)', 'Identificar fármaco, dosis e INR cuando aplique; valorar riesgo de hemorragia con el médico tratante.'],
      ['antiagregantes', 'Antiagregantes plaquetarios (AAS, clopidogrel u otros)', 'Registrar fármaco e indicación; no suspender sin valoración del médico tratante.'],
    ] },
    { title: 'Alergias severas y riesgo anafiláctico', fields: [
      ['alergiaAnestesicos', 'Alergia a anestésicos locales (lidocaína, articaína, mepivacaína)', 'Posible reacción anafiláctica/choque; confirmar sustancia y reacción, y evitar exposición hasta aclararlo.'],
      ['alergiaAntibioticos', 'Alergia a penicilina u otros antibióticos', 'Posible reacción anafiláctica/choque; registrar fármaco y reacción y valorar alternativas clínicas.'],
      ['alergiaAines', 'Alergia a AINEs o analgésicos', 'Posible reacción anafiláctica/choque; registrar fármaco y reacción y evitar el agente confirmado.'],
      ['alergiaLatex', 'Alergia al látex', 'Posible reacción anafiláctica/choque; preparar entorno y materiales libres de látex.'],
      ['alergiaYodo', 'Alergia al yodo', 'Posible reacción anafiláctica/choque; confirmar agente y reacción antes de usar productos relacionados.'],
      ['alergiaHipoclorito', 'Alergia a cloro, hipoclorito u otros agentes químicos', 'Posible reacción anafiláctica/choque; confirmar agente y reacción y evitar el producto causal.'],
    ] },
    { title: 'Endocrino-metabólicos', fields: [
      ['diabetes', 'Diabetes mellitus', 'Registrar tipo y control; planear alimentación/medicación y prevenir hipoglucemia, infección y retraso de cicatrización.'],
      ['tiroides', 'Trastorno tiroideo (incluye hipertiroidismo)', 'Confirmar control y tratamiento; valorar cuidadosamente el uso de vasoconstrictores.'],
      ['insuficienciaSuprarrenal', 'Insuficiencia suprarrenal o corticoterapia prolongada', 'Valorar riesgo de crisis adrenal y necesidad de coordinación médica.'],
    ] },
    { title: 'Medicamentos de alto impacto odontológico', fields: [
      ['antiresortivos', 'Bifosfonatos o denosumab', 'Valorar riesgo de osteonecrosis de los maxilares (MRONJ) antes de cirugía, extracción o implante.'],
      ['medicamentosGlp1', 'Medicamentos GLP-1 (semaglutida, tirzepatida, liraglutida u otros)', 'Registrar fármaco y pauta; valorar vaciamiento gástrico y riesgo de aspiración si se contempla sedación.'],
      ['oncologiaInmunosupresion', 'Quimioterapia, radioterapia de cabeza/cuello o inmunosupresores', 'Coordinar con el equipo tratante; valorar infección oportunista y osteorradionecrosis/complicaciones óseas.'],
    ] },
    { title: 'Respiratorios, neurológicos, renales y hepáticos', fields: [
      ['asma', 'Asma bronquial (indicar inhalador de rescate)', 'Confirmar control, desencadenantes y disponibilidad del inhalador de rescate.'],
      ['epoc', 'EPOC', 'Valorar estabilidad respiratoria y tolerancia a la posición/sedación.'],
      ['epilepsia', 'Epilepsia o convulsiones', 'Registrar control, última crisis y medicación; planear manejo seguro.'],
      ['sincope', 'Desmayos frecuentes', 'Valorar causa, control postural y riesgo durante la atención.'],
      ['vertigo', 'Vértigo o mareos', 'Registrar causa y síntomas; ajustar cambios de posición y valorar estabilidad.'],
      ['enfermedadRenal', 'Enfermedad renal crónica o diálisis', 'Valorar función renal, horario de diálisis, sangrado e indicaciones farmacológicas.'],
      ['enfermedadHepatica', 'Enfermedad hepática grave', 'Valorar metabolismo de fármacos y coagulación con el equipo tratante.'],
    ] },
    { title: 'Infecciosos y otros antecedentes', fields: [
      ['hepatitis', 'Hepatitis B o C', 'Aplicar precauciones estándar y registrar información clínica pertinente.'],
      ['vih', 'VIH', 'Aplicar precauciones estándar y valorar estado clínico/interacciones farmacológicas.'],
      ['tuberculosis', 'Tuberculosis', 'Valorar estado infeccioso y medidas de control antes de la atención.'],
      ['digestivo', 'Enfermedad del aparato digestivo', 'Registrar diagnóstico, tratamiento y consideraciones clínicas relevantes.'],
      ['artritis', 'Artritis', 'Registrar diagnóstico, tratamiento y limitaciones funcionales relevantes.'],
      ['anticonceptivos', 'Uso de anticonceptivos (indicar tipo)', 'Registrar tipo si es pertinente para el plan de atención.'],
      ['embarazo', 'Embarazo (indicar semanas o meses)', 'Registrar etapa y valorar el procedimiento con el equipo tratante.'],
    ] },
  ].map((group) => ({
    ...group,
    fields: group.fields.map(([key, label, precaution]) => ({
      key, label, precaution, vital: group.title !== 'Infecciosos y otros antecedentes',
      detailPlaceholder: {
        hipertension: 'Controlada/descompensada; cifras recientes y tratamiento',
        cardiopatiaIsquemica: 'Diagnóstico, fecha del evento/infarto, control y medicamentos',
        anticoagulantes: 'Fármaco, dosis, INR/fecha si usa warfarina',
        antiagregantes: 'Fármaco, dosis e indicación',
        diabetes: 'Tipo, glucemia/HbA1c más reciente, control y tratamiento',
        tiroides: 'Tipo, control y tratamiento actual',
        antiresortivos: 'Fármaco, vía, última dosis y duración del tratamiento',
        medicamentosGlp1: 'Fármaco, dosis, pauta y última dosis',
        asma: 'Control, última crisis e inhalador de rescate',
        embarazo: 'Semanas/meses de gestación',
      }[key] || 'Detalle, fecha, control, fármaco o reacción',
    })),
  }));
  const medicalDetailFields = [
    ['condicionesDiagnosticadas', 'Condiciones diagnosticadas'],
    ['tratamientoMedicoActual', 'Tratamiento médico actual'], ['medicamentosActuales', 'Medicamentos actuales'],
    ['medicamentoGLP1', 'Medicamento GLP-1'], ['saludMental', 'Atención o medicación de salud mental'],
    ['hospitalizacionCirugiaPrevia', 'Hospitalización o cirugía previa'], ['alergias', 'Alergias (detalle)'],
    ['sangradoProlongado', 'Sangrado prolongado'], ['embarazo', 'Embarazo (semanas o meses)'],
    ['anticonceptivos', 'Anticonceptivos'], ['consumoTabaco', 'Consumo de tabaco'],
    ['consumoAlcohol', 'Consumo de alcohol'], ['otrasSustancias', 'Otras sustancias'],
  ].map(([key, label]) => ({ key, label }));
  const examGroups = [
    { title: 'Tejidos duros y estudios radiológicos', fields: [
      { key: 'esmalte', label: 'Esmalte' }, { key: 'dentina', label: 'Dentina' }, { key: 'raiz', label: 'Raíz' },
      { key: 'huesos', label: 'Huesos' }, { key: 'cariesInterproximal', label: 'Caries interproximal' },
      { key: 'supernumerarios', label: 'Supernumerarios' }, { key: 'observacionesTejidosDuros', label: 'Observaciones' },
      { key: 'pruebasLaboratorio', label: 'Pruebas de laboratorio' }, { key: 'estudioRadiologico', label: 'Estudio radiológico' },
    ] },
    { title: 'Tejidos blandos', fields: [
      { key: 'encia', label: 'Encía' }, { key: 'insercionEpitelial', label: 'Inserción epitelial / migración' },
      { key: 'lengua', label: 'Lengua' }, { key: 'pulpaAlteraciones', label: 'Pulpa (alteraciones)' },
      { key: 'veloPaladar', label: 'Velo del paladar' }, { key: 'carrillos', label: 'Carrillos' },
      { key: 'observacionesTejidosBlandos', label: 'Observaciones' },
    ] },
    { title: 'Oclusión y ATM', fields: [
      { key: 'sobremordidaHorizontal', label: 'Sobremordida horizontal' }, { key: 'sobremordidaVertical', label: 'Sobremordida vertical' },
      { key: 'mordidaAbierta', label: 'Mordida abierta' }, { key: 'desgasteBruxismo', label: 'Desgaste / bruxismo' },
      { key: 'anoclusion', label: 'Anoclusión' }, { key: 'intercuspideo', label: 'Intercuspídeo' },
      { key: 'rechinaAprietaDientes', label: 'Rechinar o apretar dientes (día/noche)' },
    ] },
    { title: 'Hábitos', fields: [
      { key: 'bricomania', label: 'Bricomanía' }, { key: 'contraccionesMusculares', label: 'Contracciones musculares' },
      { key: 'habitosMordida', label: 'Hábitos de mordida' }, { key: 'respiracionBucal', label: 'Respiración bucal' },
      { key: 'chupadorLabios', label: 'Chupador de labios' }, { key: 'chupadorLengua', label: 'Chupador de lengua' },
      { key: 'chupadorDedos', label: 'Chupador de dedos' }, { key: 'frecuenciaHabitos', label: 'Frecuencia' },
    ] },
    { title: 'Higiene bucal y periodonto', fields: [
      { key: 'higieneBucal', label: 'Higiene bucal', type: 'select', options: ['Buena', 'Regular', 'Mala'] },
      { key: 'alimentacion', label: 'Alimentación', type: 'select', options: ['Buena', 'Mala'] },
      { key: 'cepilladosDia', label: 'Cepillados al día', type: 'number' },
      { key: 'tipoCepillo', label: 'Tipo de cepillo', type: 'select', options: ['Duro', 'Medio', 'Suave', 'Ultrasuave'] },
      { key: 'orientacionHigiene', label: 'Orientación previa de higiene bucal' },
      { key: 'tratamientoEnciasPrevio', label: 'Tratamiento previo de encías' },
      { key: 'cirugiaEnciasPrevia', label: 'Cirugía previa de encías' },
      { key: 'hemorragiasGingivales', label: 'Hemorragias gingivales' },
      { key: 'denticion', label: 'Dentición', type: 'select', options: ['Temporal', 'Permanente'] },
      { key: 'colorDental', label: 'Color dental' },
    ] },
  ].map((group, groupIndex) => ({
    ...group,
    fields: group.fields.map((field, index) => typeof field === 'object'
      ? { type: 'text', ...field } : { key: `examen${groupIndex}_${index}`, label: field, type: 'text' }),
  }));
  const findingCatalog = ['Vigilancia', 'Caries', 'Sellador', 'Resina', 'Amalgama', 'Implante', 'Corona', 'Endodoncia', 'Fractura', 'Ausente', 'Extracción', 'Prótesis'];
  const stageOptions = [
    { value: 'initial', label: 'Situación inicial', color: '#B0713C' },
    { value: 'planned', label: 'Por tratar', color: '#A8432B' },
    { value: 'completed', label: 'Realizado', color: '#0E5C56' },
  ];
  const consentTitle = 'DECLARACIÓN DE VERACIDAD, CONSENTIMIENTO INFORMADO Y ACEPTACIÓN DE RESPONSABILIDAD DEL PACIENTE';
  const consentParagraphs = [
    'Con fundamento en las Normas Oficiales Mexicanas NOM-004-SSA3-2012 (Del expediente clínico, numeral 10.1) y NOM-013-SSA2-2015 (Para la prevención y control de enfermedades bucales), así como en las directrices internacionales de bioética y seguridad del paciente de la OMS y la FDI World Dental Federation, declaro bajo protesta de decir verdad que toda la información médica, antecedentes patológicos, alergias, medicamentos, hábitos y condiciones sistémicas asentadas en esta Historia Clínica son verídicos, actuales y completos.',
    'Manifiesto haber sido informado(a) de manera clara, comprensible y suficiente por el profesional tratante sobre mi estado de salud bucodental, el diagnóstico, los procedimientos propuestos, las alternativas terapéuticas y los riesgos, complicaciones o eventos adversos —incluidos aquellos de carácter sistémico o vital— que conlleva recibir atención odontológica presentando los padecimientos o factores de riesgo aquí declarados.',
    'Reconozco expresamente que omitir, alterar u ocultar información médica compromete gravemente mi integridad física y vital durante la atención clínica y anestésica. En consecuencia, otorgo mi consentimiento libre, expreso e informado para la realización de los procedimientos acordados y acepto y asumo toda la responsabilidad derivada de la veracidad o inexactitud de los datos proporcionados, de la decisión de someterme al tratamiento conociendo mis padecimientos de base y sus riesgos inherentes, así como de las consecuencias clínicas derivadas del incumplimiento de las indicaciones médicas, interconsultas o cuidados postoperatorios prescritos.',
  ];
  const diseaseDefinitions = [
    ['hipertension', 'hipertension', true], ['cardiopatia', 'cardiopatiaIsquemica', true],
    ['fiebreReumatica', 'fiebreReumatica', true], ['marcapasos', 'marcapasos', true],
    ['endocarditisPrevia', 'endocarditis', true], ['problemasCoagulacion', 'coagulacion', true],
    ['anticoagulantesAntiagregantes', 'anticoagulantes', true], ['anticoagulantesAntiagregantes', 'antiagregantes', true], ['diabetes', 'diabetes', true],
    ['tiroides', 'tiroides', true], ['insuficienciaSuprarrenal', 'insuficienciaSuprarrenal', true],
    ['bifosfonatosDenosumab', 'antiresortivos', true],
    ['quimioRadioterapiaCabezaCuello', 'oncologiaInmunosupresion', true],
    ['inmunosupresores', 'oncologiaInmunosupresion', true],
    ['aparatoRespiratorioAsmaEpoc', 'asma', true], ['aparatoRespiratorioAsmaEpoc', 'epoc', true],
    ['sistemaNerviosoEpilepsia', 'epilepsia', true], ['desmayosVertigosMareos', 'sincope', true],
    ['desmayosVertigosMareos', 'vertigo', true], ['enfermedadRenal', 'enfermedadRenal', true],
    ['enfermedadHepatica', 'enfermedadHepatica', true],
    ['aparatoDigestivo', 'digestivo', false], ['artritis', 'artritis', false],
    ['infectocontagiosas', 'hepatitis', false], ['infectocontagiosas', 'vih', false],
    ['infectocontagiosas', 'tuberculosis', false],
  ];
  const structuredHistoryKeys = [
    'condicionesDiagnosticadas', 'tratamientoMedicoActual', 'medicamentosActuales', 'medicamentoGLP1',
    'saludMental', 'hospitalizacionCirugiaPrevia', 'alergias', 'sangradoProlongado', 'embarazo',
    'anticonceptivos', 'consumoTabaco', 'consumoAlcohol', 'otrasSustancias',
  ];
  const examAliases = {
    tejidosDuros: ['esmalte', 'dentina', 'raiz', 'huesos', 'cariesInterproximal', 'supernumerarios', 'observacionesTejidosDuros'],
    tejidosBlandos: ['encia', 'insercionEpitelial', 'lengua', 'pulpaAlteraciones', 'veloPaladar', 'carrillos', 'observacionesTejidosBlandos'],
    oclusion: ['sobremordidaHorizontal', 'sobremordidaVertical', 'mordidaAbierta', 'desgasteBruxismo', 'anoclusion', 'intercuspideo', 'rechinaAprietaDientes'],
    habitos: ['bricomania', 'contraccionesMusculares', 'habitosMordida', 'respiracionBucal', 'chupadorLabios', 'chupadorLengua', 'chupadorDedos', 'frecuenciaHabitos'],
    higienePeriodonto: ['higieneBucal', 'alimentacion', 'cepilladosDia', 'tipoCepillo', 'tratamientoEnciasPrevio', 'cirugiaEnciasPrevia', 'orientacionHigiene', 'hemorragiasGingivales', 'denticion', 'colorDental'],
  };
  const profileAliases = {
    sexo: 'sexo', ocupacion: 'ocupacion', referencia: 'referencia', fechaInicioTratamiento: 'fechaInicioTratamiento',
    fechaTerminoEstimado: 'fechaEstimadaTermino', tipoConsulta: 'tipoConsulta',
    medicoTratanteNombreTel: 'medicoTratante', contactoEmergenciaNombre: 'contactoEmergencia',
  };
  function canonicalExamKey(key) {
    if (key === 'observacionesTejidosDuros' || key === 'observacionesTejidosBlandos') return 'observaciones';
    if (key === 'frecuenciaHabitos') return 'frecuencia';
    if (key === 'cepilladosDia') return 'cepilladosAlDia';
    return key;
  }
  const detailDefaults = {
    condicionesDiagnosticadas: { estado: 'sin_registrar', condiciones: [], detalle: '' },
    tratamientoMedicoActual: { estado: 'sin_registrar', tipo: '', detalle: '' },
    medicamentosActuales: { estado: 'sin_registrar', detalle: '' },
    medicamentoGLP1: { estado: 'sin_registrar', detalle: '' },
    saludMental: { estado: 'sin_registrar', detalle: '' },
    hospitalizacionCirugiaPrevia: { estado: 'sin_registrar', motivo: '' },
    alergias: { estado: 'sin_registrar', detalle: '' },
    sangradoProlongado: { estado: 'sin_registrar', detalle: '' },
    embarazo: { estado: 'sin_registrar', meses: '' },
    anticonceptivos: { estado: 'sin_registrar', tipo: '' },
    consumoTabaco: { estado: 'sin_registrar', frecuencia: '' },
    consumoAlcohol: { estado: 'sin_registrar', frecuencia: '' },
    otrasSustancias: { estado: 'sin_registrar', detalle: '' },
  };
  const structuredHistoryFields = [
    { key: 'condicionesDiagnosticadas', label: 'Condiciones diagnosticadas', detailKey: 'detalle', detailPlaceholder: 'Diagnósticos separados por coma; agrega el contexto en texto libre' },
    { key: 'tratamientoMedicoActual', label: 'Tratamiento médico actual', detailKey: 'detalle', types: ['Médico', 'Dental'] },
    { key: 'medicamentosActuales', label: 'Medicamentos actuales', detailKey: 'detalle' },
    { key: 'medicamentoGLP1', label: 'Medicamento GLP-1', detailKey: 'detalle' },
    { key: 'saludMental', label: 'Atención o medicación de salud mental', detailKey: 'detalle' },
    { key: 'hospitalizacionCirugiaPrevia', label: 'Hospitalización o cirugía previa', detailKey: 'motivo' },
    { key: 'alergias', label: 'Alergias', detailKey: 'detalle' },
    { key: 'sangradoProlongado', label: 'Sangrado prolongado', detailKey: 'detalle' },
    { key: 'embarazo', label: 'Embarazo', detailKey: 'meses' },
    { key: 'anticonceptivos', label: 'Anticonceptivos', detailKey: 'tipo' },
    { key: 'consumoTabaco', label: 'Consumo de tabaco', detailKey: 'frecuencia' },
    { key: 'consumoAlcohol', label: 'Consumo de alcohol', detailKey: 'frecuencia' },
    { key: 'otrasSustancias', label: 'Otras sustancias', detailKey: 'detalle' },
  ];
  const sessionNoteTemplates = [
    { id: 'prophylaxis-scaling', label: 'Profilaxis y detartraje', body: 'Procedimiento: profilaxis y detartraje.\nHallazgos:\nTolerancia:\nIndicaciones de higiene:\nSeguimiento:' },
    { id: 'composite-restoration', label: 'Restauración con resina', body: 'Diente(s) y superficie(s):\nDiagnóstico:\nProcedimiento y material:\nAnestesia (si aplica):\nHallazgos / tolerancia:\nIndicaciones:' },
    { id: 'simple-extraction', label: 'Extracción simple', body: 'Diente(s):\nIndicación:\nProcedimiento realizado:\nHallazgos / incidentes:\nIndicaciones postoperatorias:\nSeguimiento:' },
    { id: 'root-planing', label: 'Curetaje / Raspado radicular', body: 'Zona(s) tratada(s):\nHallazgos periodontales:\nProcedimiento realizado:\nTolerancia:\nIndicaciones:\nSeguimiento:' },
    { id: 'pit-fissure-sealant', label: 'Sellador de fosetas y fisuras', body: 'Diente(s):\nSuperficie(s):\nProcedimiento y material:\nHallazgos / tolerancia:\nIndicaciones:\nSeguimiento:' },
    { id: 'postoperative-follow-up', label: 'Control / Revisión postoperatoria', body: 'Procedimiento previo y fecha:\nEvolución / síntomas:\nHallazgos:\nProcedimiento / ajustes:\nIndicaciones:\nPlan de seguimiento:' },
  ];
  const anestheticOptions = [
    { id: 'lidocaine-2-epi', label: 'Lidocaína 2% con epinefrina', mgPerKg: 4.4, absoluteMaxMg: 300, mgPerCartridge: 36, epinephrine: true, adultReferenceMgPerKg: 7, adultReferenceMaxMg: 500 },
    { id: 'lidocaine-2-plain', label: 'Lidocaína 2% sin vasoconstrictor', mgPerKg: 4.4, absoluteMaxMg: 300, mgPerCartridge: 36, epinephrine: false },
    { id: 'articaine-4-epi', label: 'Articaína 4% con epinefrina', mgPerKg: 7, absoluteMaxMg: 500, mgPerCartridge: 72, epinephrine: true, articaine: true },
    { id: 'mepivacaine-3-plain', label: 'Mepivacaína 3% sin vasoconstrictor', mgPerKg: 4.4, absoluteMaxMg: 300, mgPerCartridge: 54, epinephrine: false },
    { id: 'mepivacaine-2-epi', label: 'Mepivacaína 2% con vasoconstrictor', mgPerKg: 4.4, absoluteMaxMg: 300, mgPerCartridge: 36, epinephrine: true },
  ];
  const HISTORY_REVIEW_DAYS = 180;
  const DAY_MS = 24 * 60 * 60 * 1000;
  function getHistoryReviewDate(patient = {}) {
    const candidates = [patient.antecedentesRevisadosAt, patient.medicalHistoryReviewedAt, patient.createdAt, patient.updatedAt];
    for (const candidate of candidates) {
      if (candidate && Number.isFinite(Date.parse(candidate))) return new Date(candidate).toISOString();
    }
    return new Date().toISOString();
  }
  function needsHistoryReview(patient = {}, now = Date.now()) {
    const recordedDates = [patient.antecedentesRevisadosAt, patient.medicalHistoryReviewedAt]
      .map((value) => Date.parse(value || '')).filter(Number.isFinite);
    const reviewedAt = recordedDates.length ? Math.min(...recordedDates) : Date.parse(getHistoryReviewDate(patient));
    return !Number.isFinite(reviewedAt) || now - reviewedAt > HISTORY_REVIEW_DAYS * DAY_MS;
  }
  function calculateAnestheticDose(weightKg, anestheticId, options = {}) {
    const weight = Number(weightKg);
    if (!Number.isFinite(weight) || weight <= 0 || weight > 300) throw new Error('Ingresa un peso válido entre 0.1 y 300 kg.');
    const anesthetic = anestheticOptions.find((option) => option.id === anestheticId);
    if (!anesthetic) throw new Error('Selecciona un anestésico válido.');
    const age = Number(options.ageYears);
    if (options.ageYears !== undefined && (!Number.isFinite(age) || age < 0 || age > 120)) {
      throw new Error('Ingresa una edad válida entre 0 y 120 años.');
    }
    const maxMg = Math.min(weight * anesthetic.mgPerKg, anesthetic.absoluteMaxMg);
    const cartridges = Math.floor((maxMg / anesthetic.mgPerCartridge) * 2) / 2;
    const warnings = [];
    if (anesthetic.articaine && Number.isFinite(age) && age < 4) warnings.push('Articaína: no usar en menores de 4 años según la ficha técnica del producto.');
    if (anesthetic.epinephrine && options.cardiovascularRisk) warnings.push('Antecedente cardiovascular o hipertensión: valorar individualmente la necesidad y cantidad de epinefrina antes de cualquier procedimiento.');
    if (anesthetic.epinephrine) warnings.push('Recordatorio: límite orientativo de epinefrina 0.04 mg; equivale aproximadamente a 2 cartuchos de 1.8 ml a 1:100,000. Verifica la concentración real y la valoración clínica.');
    return {
      anesthetic: anesthetic.label,
      weightKg: weight,
      maximumDoseMg: Number(maxMg.toFixed(2)),
      maximumCartridges: cartridges,
      cartridgeMg: anesthetic.mgPerCartridge,
      warnings,
    };
  }
  function createClinicalDefaults() {
    const blankFields = (fields) => Object.fromEntries(fields.map(({ key }) => [key, '']));
    const medicalHistory = {};
    for (const group of riskGroups) for (const { key } of group.fields) medicalHistory[key] = { active: false, detail: '' };
    return {
      clinicalProfile: blankFields(profileFields), vitalSigns: blankFields(vitalFields),
      medicalDetails: blankFields(medicalDetailFields), medicalHistory,
      exam: Object.fromEntries(examGroups.flatMap((group) => group.fields.map(({ key }) => [key, '']))),
      consent: { accepted: false, representativeName: '', relationship: '', acceptedAt: '', signatureDataUrl: '' },
      odontogramFindings: [],
    };
  }
  function normalizePatient(patient = {}) {
    const defaults = createClinicalDefaults();
    const incoming = patient && typeof patient === 'object' ? patient : {};
    const normalized = { ...defaults, ...incoming };
    normalized.antecedentesRevisadosAt = getHistoryReviewDate(incoming);
    normalized.antecedentesRevisadosPor = String(incoming.antecedentesRevisadosPor || incoming.medicalHistoryReviewedBy || '');
    normalized.medicalHistoryReviewedAt = normalized.antecedentesRevisadosAt;
    normalized.medicalHistoryReviewedBy = normalized.antecedentesRevisadosPor;
    normalized.odontogramaModo = ['permanente', 'temporal', 'mixta'].includes(incoming.odontogramaModo)
      ? incoming.odontogramaModo : 'permanente';
    for (const key of ['clinicalProfile', 'vitalSigns', 'medicalDetails', 'medicalHistory', 'exam', 'consent']) {
      normalized[key] = { ...defaults[key], ...(incoming[key] && typeof incoming[key] === 'object' ? incoming[key] : {}) };
    }
    for (const [currentKey, legacyKey] of [
      ['medicamentoGLP1', 'medicamentoGlp1'],
      ['hospitalizacionCirugiaPrevia', 'hospitalizacionCirugia'],
      ['embarazo', 'embarazoDetalle'],
    ]) {
      if (!normalized.medicalDetails[currentKey] && incoming.medicalDetails && incoming.medicalDetails[legacyKey]) {
        normalized.medicalDetails[currentKey] = incoming.medicalDetails[legacyKey];
      }
    }
    for (const key of Object.keys(defaults.medicalHistory)) {
      const entry = normalized.medicalHistory[key];
      normalized.medicalHistory[key] = entry && typeof entry === 'object'
        ? { active: Boolean(entry.active), detail: String(entry.detail || '') }
        : { active: false, detail: '' };
    }
    normalized.odontogramFindings = Array.isArray(incoming.odontogramFindings)
      ? incoming.odontogramFindings.filter((finding) => finding && typeof finding === 'object').map((finding) => ({ ...finding }))
      : [];
    normalized.consent.accepted = Boolean(normalized.consent.accepted);
    for (const [canonical, legacy] of Object.entries(profileAliases)) {
      const topLevel = incoming[canonical];
      const profileValue = normalized.clinicalProfile[legacy];
      normalized[canonical] = topLevel !== undefined ? topLevel : profileValue || '';
      normalized.clinicalProfile[legacy] = topLevel !== undefined ? topLevel : profileValue || '';
    }
    normalized.telefonoMedico = incoming.telefonoMedico !== undefined
      ? incoming.telefonoMedico : normalized.clinicalProfile.telefonoMedico || '';
    normalized.medicoTratanteNombreTel = incoming.medicoTratanteNombreTel !== undefined
      ? incoming.medicoTratanteNombreTel
      : [normalized.clinicalProfile.medicoTratante || '', normalized.clinicalProfile.telefonoMedico || ''].filter(Boolean).join(' · ');
    normalized.contactoEmergenciaTel = incoming.contactoEmergenciaTel !== undefined
      ? incoming.contactoEmergenciaTel : normalized.clinicalProfile.telefonoEmergencia || '';
    if (incoming.medicoTratanteNombreTel && !normalized.clinicalProfile.medicoTratante) {
      const [doctor, phone = ''] = String(incoming.medicoTratanteNombreTel).split(' · ');
      normalized.clinicalProfile.medicoTratante = doctor;
      if (!normalized.clinicalProfile.telefonoMedico) normalized.clinicalProfile.telefonoMedico = phone;
    }
    if (incoming.contactoEmergenciaNombre !== undefined && !normalized.clinicalProfile.contactoEmergencia) {
      normalized.clinicalProfile.contactoEmergencia = incoming.contactoEmergenciaNombre;
    }
    if (incoming.contactoEmergenciaTel !== undefined && !normalized.clinicalProfile.telefonoEmergencia) {
      normalized.clinicalProfile.telefonoEmergencia = incoming.contactoEmergenciaTel;
    }
    normalized.fechaTerminoEstimado = normalized.fechaTerminoEstimado || normalized.fechaEstimadaTermino || '';
    normalized.fechaEstimadaTermino = normalized.fechaEstimadaTermino || normalized.fechaTerminoEstimado;
    normalized.tipoConsulta = Array.isArray(normalized.tipoConsulta) ? normalized.tipoConsulta : (normalized.tipoConsulta ? [normalized.tipoConsulta] : []);
    normalized.signosVitales = {
      pesoKg: normalized.vitalSigns.pesoKg || '',
      tensionArterial: normalized.vitalSigns.tensionArterial || '',
      frecuenciaCardiaca: normalized.vitalSigns.frecuenciaCardiaca || '',
      saturacionO2: normalized.vitalSigns.saturacionO2 || normalized.vitalSigns.saturacionOxigeno || '',
      glucemiaCapilar: normalized.vitalSigns.glucemiaCapilar || '',
      clasificacionASA: normalized.vitalSigns.clasificacionASA || normalized.vitalSigns.asa || '',
      ...(incoming.signosVitales && typeof incoming.signosVitales === 'object' ? incoming.signosVitales : {}),
    };
    normalized.signosVitales.saturacionOxigeno = normalized.signosVitales.saturacionO2;
    normalized.signosVitales.asa = normalized.signosVitales.clasificacionASA;
    normalized.vitalSigns = {
      ...normalized.vitalSigns,
      ...normalized.signosVitales,
      saturacionOxigeno: normalized.signosVitales.saturacionO2,
      asa: normalized.signosVitales.clasificacionASA,
    };
    const oldHistory = normalized.medicalHistory;
    const diseases = incoming.antecedentesMedicos && incoming.antecedentesMedicos.enfermedades
      ? { ...incoming.antecedentesMedicos.enfermedades } : {};
    for (const diseaseKey of new Set(diseaseDefinitions.map(([key]) => key))) {
      const entries = diseaseDefinitions.filter(([key]) => key === diseaseKey).map(([, legacyKey]) =>
        oldHistory[legacyKey] || { active: false, detail: '' });
      if (Object.prototype.hasOwnProperty.call(diseases, diseaseKey)) diseases[diseaseKey] = Boolean(diseases[diseaseKey]);
      else diseases[diseaseKey] = entries.some((entry) => Boolean(entry.active));
      const withDetail = entries.find((entry) => entry.active && entry.detail);
      if (withDetail && !diseases.notas) diseases.notas = withDetail.detail;
    }
    normalized.antecedentesMedicos = {
      ...(incoming.antecedentesMedicos && typeof incoming.antecedentesMedicos === 'object' ? incoming.antecedentesMedicos : {}),
      enfermedades: diseases,
      notasAdicionales: incoming.antecedentesMedicos && incoming.antecedentesMedicos.notasAdicionales
        ? incoming.antecedentesMedicos.notasAdicionales : incoming.padecimientos || '',
    };
    diseases.otrosDetalle = diseases.otrosDetalle || normalized.antecedentesMedicos.notasAdicionales || '';
    for (const key of structuredHistoryKeys) {
      const source = normalized.antecedentesMedicos[key];
      const defaultsForKey = detailDefaults[key];
      if (source && typeof source === 'object') normalized.antecedentesMedicos[key] = { ...defaultsForKey, ...source };
      else {
        const text = normalized.medicalDetails[key] || '';
        const valueKey = 'detalle' in defaultsForKey ? 'detalle'
          : 'motivo' in defaultsForKey ? 'motivo' : 'meses' in defaultsForKey ? 'meses'
            : 'tipo' in defaultsForKey ? 'tipo' : 'frecuencia';
        normalized.antecedentesMedicos[key] = { ...defaultsForKey, ...(text ? { estado: 'si' } : {}), [valueKey]: text };
      }
    }
    for (const [diseaseKey, legacyKey] of diseaseDefinitions) {
      if (!oldHistory[legacyKey]) oldHistory[legacyKey] = { active: false, detail: '' };
      oldHistory[legacyKey] = {
        active: Boolean(diseases[diseaseKey]),
        detail: diseases[diseaseKey] ? (diseases.notas || oldHistory[legacyKey].detail || '') : oldHistory[legacyKey].detail || '',
      };
    }
    normalized.medicalHistory = oldHistory;
    const existingExam = incoming.examenEstomatologico && typeof incoming.examenEstomatologico === 'object'
      ? incoming.examenEstomatologico : {};
    const legacyExamFields = [
      ['esmalte', 'dentina', 'raiz', 'huesos', 'cariesInterproximal', 'supernumerarios', 'observacionesTejidosDuros'],
      ['encia', 'insercionEpitelial', 'lengua', 'pulpaAlteraciones', 'veloPaladar', 'carrillos', 'observacionesTejidosBlandos'],
      ['sobremordidaHorizontal', 'sobremordidaVertical', 'mordidaAbierta', 'desgasteBruxismo', 'anoclusion', 'intercuspideo', 'rechinaAprietaDientes'],
      ['bricomania', 'contraccionesMusculares', 'habitosMordida', 'respiracionBucal', 'chupadoresFrecuencia'],
      ['higieneBucal', 'alimentacion', 'cepilladosDia', 'tipoCepillo', 'orientacionHigiene', 'tratamientoCirugiaEncias', 'hemorragiasGingivales', 'denticion', 'colorDental'],
    ];
    const migratedExam = { ...(incoming.exam || {}) };
    legacyExamFields.forEach((fields, groupIndex) => fields.forEach((key, fieldIndex) => {
      if (migratedExam[key] === undefined && migratedExam[`examen${groupIndex}_${fieldIndex}`] !== undefined) {
        migratedExam[key] = migratedExam[`examen${groupIndex}_${fieldIndex}`];
      }
    }));
    normalized.examenEstomatologico = {};
    for (const [group, keys] of Object.entries(examAliases)) {
      const source = existingExam[group] && typeof existingExam[group] === 'object' ? existingExam[group] : {};
      normalized.examenEstomatologico[group] = Object.fromEntries(keys.map((key) => {
        const canonicalKey = canonicalExamKey(key);
        const value = source[canonicalKey] !== undefined ? source[canonicalKey] : migratedExam[key] || '';
        return [canonicalKey, value];
      }));
      for (const key of keys) {
        normalized.exam[key] = normalized.examenEstomatologico[group][canonicalExamKey(key)];
      }
    }
    normalized.examenEstomatologico.oclusion.rechinaAprietaDientes =
      normalized.examenEstomatologico.oclusion.rechinaAprietaDientes || normalized.examenEstomatologico.habitos.rechinaAprietaDientes || '';
    diseases.pruebasLaboratorio = diseases.pruebasLaboratorio || normalized.examenEstomatologico.tejidosDuros.pruebasLaboratorio || '';
    diseases.estudioRadiologico = diseases.estudioRadiologico || normalized.examenEstomatologico.tejidosDuros.estudioRadiologico || '';
    diseases.otrosDetalle = diseases.otrosDetalle || normalized.antecedentesMedicos.notasAdicionales || '';
    const validFdi = (tooth) => {
      const number = Number(tooth);
      const quadrant = Math.floor(number / 10);
      const position = number % 10;
      return Number.isInteger(number) && ((quadrant >= 1 && quadrant <= 4 && position >= 1 && position <= 8)
        || (quadrant >= 5 && quadrant <= 8 && position >= 1 && position <= 5));
    };
    const legacyRecords = [];
    for (const tooth of incoming.dientesPlan || []) legacyRecords.push({ diente: Number(tooth), superficie: 'Diente completo', hallazgo: 'Vigilancia', etapa: 'Por tratar', nota: '', registradoPor: '', fechaRegistro: '' });
    for (const tooth of incoming.dientesTratadosManual || []) legacyRecords.push({ diente: Number(tooth), superficie: 'Diente completo', hallazgo: 'Realizado', etapa: 'Realizado', nota: '', registradoPor: '', fechaRegistro: '' });
    const sourceRecords = Array.isArray(incoming.odontogramaRegistros) ? incoming.odontogramaRegistros
      : Array.isArray(incoming.odontogramFindings) && incoming.odontogramFindings.length ? [
        ...incoming.odontogramFindings.map((entry) => ({
        ...entry,
        diente: entry.diente ?? entry.tooth,
        superficie: entry.superficie ?? entry.surface,
        hallazgo: entry.hallazgo ?? entry.finding,
        etapa: entry.etapa ?? ({ initial: 'Situación inicial', planned: 'Por tratar', completed: 'Realizado' }[entry.stage] || entry.stage),
        registradoPor: entry.registradoPor ?? entry.operator,
        fechaRegistro: entry.fechaRegistro ?? (entry.recordedAt ? formatClinicalDate(entry.recordedAt) : ''),
        })),
        ...legacyRecords.filter((legacy) => !incoming.odontogramFindings.some((entry) => {
          const mapped = {
            diente: entry.diente ?? entry.tooth, superficie: entry.superficie ?? entry.surface,
            hallazgo: entry.hallazgo ?? entry.finding,
            etapa: entry.etapa ?? ({ initial: 'Situación inicial', planned: 'Por tratar', completed: 'Realizado' }[entry.stage] || entry.stage),
          };
          return Number(mapped.diente) === legacy.diente && (mapped.superficie || 'Diente completo') === legacy.superficie
            && (mapped.hallazgo || '') === legacy.hallazgo && mapped.etapa === legacy.etapa;
        })),
      ] : legacyRecords;
    normalized.odontogramaRegistros = sourceRecords.filter((entry) => entry && validFdi(entry.diente)).map((entry) => ({
      id: entry.id || `${entry.diente}-${entry.superficie}-${entry.fechaRegistro || 'legacy'}`,
      diente: Number(entry.diente),
      superficie: entry.superficie || 'Diente completo',
      hallazgo: entry.hallazgo || '',
      etapa: entry.etapa || 'Situación inicial',
      nota: entry.nota || '',
      registradoPor: entry.registradoPor || '',
      fechaRegistro: entry.fechaRegistro || '',
    }));
    normalized.odontogramFindings = normalized.odontogramaRegistros.map((entry) => ({
      id: entry.id, tooth: entry.diente, surface: entry.superficie, finding: entry.hallazgo,
      stage: ({ 'Situación inicial': 'initial', 'Por tratar': 'planned', Realizado: 'completed' })[entry.etapa] || entry.etapa,
      note: entry.nota, operator: entry.registradoPor, recordedAt: parseClinicalDate(entry.fechaRegistro),
    }));
    const legal = incoming.consentimientoLegal && typeof incoming.consentimientoLegal === 'object'
      ? incoming.consentimientoLegal : {};
    if (legal.aceptado !== undefined) normalized.consent.accepted = Boolean(legal.aceptado);
    if (legal.nombreFirmante !== undefined) normalized.consent.representativeName = legal.nombreFirmante;
    if (legal.parentesco !== undefined) normalized.consent.relationship = legal.parentesco;
    if (legal.fechaAceptacion !== undefined) normalized.consent.acceptedAt = legal.fechaAceptacion;
    if (legal.firmaDataUrl !== undefined) normalized.consent.signatureDataUrl = legal.firmaDataUrl;
    normalized.consentimientoLegal = {
      aceptado: normalized.consent.accepted,
      nombreFirmante: normalized.consent.representativeName || '',
      esTutorLegal: Boolean(legal.esTutorLegal),
      parentesco: normalized.consent.relationship || '',
      fechaAceptacion: normalized.consent.acceptedAt || '',
      firmaDataUrl: normalized.consent.signatureDataUrl || '',
      riesgosInformados: Array.isArray(legal.riesgosInformados) ? legal.riesgosInformados : [],
      ...legal,
    };
    return normalized;
  }
  function formatClinicalDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : `${date.getDate()}/${date.getMonth() + 1}/${date.getFullYear()}`;
  }
  function parseClinicalDate(value) {
    const match = String(value || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    return match ? new Date(Number(match[3]), Number(match[2]) - 1, Number(match[1])).toISOString() : '';
  }
  function getRiskAlerts(patient) {
    const normalized = normalizePatient(patient);
    const alerts = riskGroups.flatMap((group) => group.fields
      .filter(({ key, vital }) => vital && normalized.medicalHistory[key].active)
      .map(({ key, label, precaution }) => ({ key, label, precaution, detail: normalized.medicalHistory[key].detail })));
    const glp1 = normalized.antecedentesMedicos.medicamentoGLP1;
    if (glp1 && glp1.estado === 'si' && !alerts.some((entry) => entry.key === 'medicamentosGlp1')) {
      alerts.push({ key: 'medicamentoGLP1', label: 'GLP-1 / Precaución en sedación', detail: glp1.detalle, precaution: 'Valorar vaciamiento gástrico y riesgo de aspiración si se contempla sedación.' });
    }
    const allergy = normalized.antecedentesMedicos.alergias;
    if (allergy && allergy.estado === 'si' && !alerts.some((entry) => entry.key.startsWith('alergia'))) {
      alerts.push({ key: 'alergias', label: 'Alergias / Riesgo anafiláctico', detail: allergy.detalle, precaution: 'Confirmar sustancia y reacción; evitar exposición al agente identificado y preparar atención segura.' });
    }
    return alerts;
  }
  return {
    profileFields, vitalFields, riskGroups, medicalDetailFields, structuredHistoryFields, examGroups, examAliases,
    canonicalExamKey, findingCatalog, stageOptions, consentTitle, consentParagraphs, createClinicalDefaults,
    normalizePatient, getRiskAlerts, diseaseDefinitions, structuredHistoryKeys, detailDefaults,
    sessionNoteTemplates, anestheticOptions, calculateAnestheticDose, needsHistoryReview, HISTORY_REVIEW_DAYS,
  };
});
