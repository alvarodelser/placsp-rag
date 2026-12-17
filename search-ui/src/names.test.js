import { shortContract, shortOrg } from './names.js'

describe('shortOrg', () => {
  it('drops who signs for a body, however the roles are chained', () => {
    expect(shortOrg('Alcaldía del Ayuntamiento de Coaña')).toBe('Ayto. Coaña')
    expect(shortOrg('ALCALDÍA DEL AYUNTAMIENTO VALVERDE DE LLERENA')).toBe('Ayto. Valverde de Llerena')
    expect(shortOrg('Junta de Gobierno Local del Ayuntamiento de Madrid')).toBe('Ayto. Madrid')
    expect(shortOrg('Concejal de Contratación del Ayuntamiento de Pinto')).toBe('Ayto. Pinto')
    expect(shortOrg('Presidencia de la Diputación Provincial de Jaén')).toBe('Dip. Jaén')
    expect(shortOrg('Rectorado de la Universidad de Murcia')).toBe('Univ. Murcia')
    expect(shortOrg('Aena. Dirección del Aeropuerto de Asturias')).toBe('Aeropuerto de Asturias')
  })
  it('keeps a unit that is named by what follows it', () => {
    expect(shortOrg('Dirección General de Ordenación y Promoción Turística', 40)).toBe('DG Ordenación y Promoción Turística')
  })
  it('uses the alias a body goes by', () => {
    expect(shortOrg('Consellería de Sanidade  - SERGAS')).toBe('SERGAS')
    expect(shortOrg('Fundación Centro de Investigación Enfermedades Neurológicas (CIEN)')).toBe('CIEN')
    expect(shortOrg('Instituto Municipal de Deportes (IMD)', 40)).toBe('Instituto Municipal de Deportes')   // fits: the name
  })
  it('drops legal forms, wherever they are, and stops shouting', () => {
    expect(shortOrg('GENERALI ESPAÑA, S.A. DE SEGUROS Y REASEGUROS')).toBe('Generali España')
    expect(shortOrg('Paradores de Turismo de España, S.M.E., S.A.')).toBe('Paradores de Turismo de España')
    expect(shortOrg('TAXIS Y AMBULANCIAS HABICHUELA SOCIEDAD LIMITADA')).toBe('Taxis y Ambulancias Habichuela')
    expect(shortOrg('UNION TEMPORAL DE EMPRESAS LIMPIEZAS NORTE')).toBe('UTE Limpiezas Norte')
  })
})

describe('shortContract', () => {
  it('drops the words that say it is a contract, and the kind', () => {
    expect(shortContract('Contrato menor de servicio de prevención de legionelosis')).toBe('Prevención de legionelosis')
    expect(shortContract('Servicio de limpieza de conductos')).toBe('Limpieza de conductos')
    expect(shortContract('Servicio de recepción')).toBe('Servicio de recepción')    // one word would be left
    expect(shortContract('Contrato menor SUMINISTRO productos para limpieza')).toBe('Productos para limpieza')
    expect(shortContract('Acuerdo Marco para suministros de Pertrechos y equipos de Seguridad Interior con destino a Buques de la Armada'))
      .toBe('Pertrechos y equipos de Seguridad…')
    expect(shortContract('Servei de neteja de l\'institut de Llançà.')).toBe('Neteja de l\'institut de Llançà')
  })
  it('keeps a title that says nothing else', () => {
    expect(shortContract('Servicios científico-técnicos')).toBe('Servicios científico-técnicos')
    expect(shortContract('Suministro tablets')).toBe('Suministro tablets')
  })
  it('drops a CPV code and the other language', () => {
    expect(shortContract('33698000-9-Productos clínicos / Guata per a ús mèdic')).toBe('Productos clínicos')
  })
  it('ends at a clause when one ends it short enough, else at a word', () => {
    expect(shortContract('Representación teatral en el municipio de Villarino de los Aires el día 18 del mes de octubre de 2023')).toBe('Representación teatral')
    expect(shortContract('Material para el taller de Fontanería con destino a Pabellón Ferial.')).toBe('Material para el taller de Fontanería')
    expect(shortContract('Redacción de proyecto para la Reforma del Grupo Electrógeno de la Facultad de Medicina.')).toBe('Redacción de proyecto para la Reforma…')
  })
  it("keeps a lot's number", () => {
    expect(shortContract('Contrato basado en Acuerdo Marco 2024/69 para la adquisición de guantes desechables con destino a la G.A.E III y IV. Lote 4'))
      .toBe('Guantes desechables · lote 4')
  })
})
