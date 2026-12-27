import { faker } from '@faker-js/faker'
import { defineConfig } from 'orval'

const input = { target: '../api-gateway/openapi.json' }

const camel = (value: string) => value.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase())

const operationName = (operation: { operationId?: string }, route: string, verb: string) =>
  camel((operation.operationId ?? `${verb}_${route}`).split('_api_v1')[0])

type Spec = { paths?: Record<string, Record<string, { parameters?: { in?: string; schema?: { anyOf?: { type?: string }[] } }[] }>> }

const headersWithoutNull = (spec: Spec) => {
  for (const operations of Object.values(spec.paths ?? {})) {
    for (const operation of Object.values(operations)) {
      for (const parameter of operation.parameters ?? []) {
        const variants = parameter.schema?.anyOf
        if (parameter.in === 'header' && variants) {
          const [kept] = variants.filter((variant) => variant.type !== 'null')
          parameter.schema = { ...parameter.schema, ...kept, anyOf: undefined }
        }
      }
    }
  }
  return spec
}

const serviceOperationName = (operation: { operationId?: string }, route: string, verb: string) =>
  camel(
    (operation.operationId ?? `${verb}_${route}`).replace(/_(policies|quotes|assessments|health)(_[a-z_]+)?_(get|post|put|patch|delete)$/, ''),
  )

export default defineConfig({
  api: {
    input,
    output: {
      mode: 'tags-split',
      target: 'src/api/generated/endpoints',
      schemas: 'src/api/generated/model',
      client: 'react-query',
      httpClient: 'fetch',
      mock: { generators: [{ type: 'msw', delay: 400, locale: 'fr' }] },
      clean: true,
      override: {
        operationName,
        mutator: { path: 'src/api/http.ts', name: 'apiFetch' },
        fetch: { includeHttpResponseReturnType: false },
        mock: {
          arrayMin: 3,
          arrayMax: 8,
          required: true,
          numberMin: 0,
          numberMax: 5000,
          fractionDigits: 2,
          properties: {
            policyId: () => `POL-2026-${String(faker.number.int({ min: 1, max: 999 })).padStart(3, '0')}`,
            claimId: () => `CLM-2026-${String(faker.number.int({ min: 1, max: 999_999 })).padStart(6, '0')}`,
            clientId: () => `CLI-${String(faker.number.int({ min: 1, max: 999 })).padStart(3, '0')}`,
            assessmentId: () => faker.string.uuid(),
            clientName: () => faker.person.fullName(),
            name: () => faker.person.fullName(),
            vehicleModel: () => faker.helpers.arrayElement(['Peugeot 208', 'Renault Clio V', 'Citroën C3', 'Dacia Sandero', 'Tesla Model 3', 'Toyota Yaris']),
            licensePlate: () =>
              `${faker.string.alpha({ length: 2, casing: 'upper' })}-${faker.string.numeric(3)}-${faker.string.alpha({ length: 2, casing: 'upper' })}`,
            description: () =>
              faker.helpers.arrayElement([ "Choc à l'arrière sur un parking, pare-chocs enfoncé.", 'Rayure sur la portière droite en sortant du garage.', 'Pare-brise fissuré par un gravillon sur autoroute.', "Accrochage à l'avant à un carrefour, phare cassé.", ]),
            summary: () =>
              faker.helpers.arrayElement([
                'Dégâts légers sur le pare-chocs arrière.',
                'Pare-brise à remplacer, aucun autre dégât visible.',
                'Portière droite rayée, peinture à refaire.',
              ]),
            vehicleYear: () => faker.number.int({ min: 2012, max: 2026 }),
            bonusMalus: () => faker.number.float({ min: 0.5, max: 1.5, fractionDigits: 2 }),
            premiumAmount: () => faker.number.float({ min: 280, max: 1400, fractionDigits: 2 }),
            coverageLimit: () => faker.helpers.arrayElement([10000, 15000, 25000, 50000]),
            deductible: () => faker.helpers.arrayElement([150, 300, 500]),
            claimedAmount: () => faker.number.float({ min: 150, max: 6000, fractionDigits: 2 }),
            fraudScore: () => faker.number.float({ min: 0, max: 1, fractionDigits: 2 }),
            version: () => faker.number.int({ min: 1, max: 5 }),
          },
        },
      },
    },
  },
  policy: {
    input: {
      target: '../policy-service/openapi.json',
      filters: { tags: ['Policies', 'Quotes'] },
      override: { transformer: headersWithoutNull },
    },
    output: {
      mode: 'tags-split',
      target: 'src/api/policy/endpoints',
      schemas: 'src/api/policy/model',
      client: 'react-query',
      httpClient: 'fetch',
      baseUrl: '/api/v1',
      headers: true,
      clean: true,
      override: {
        operationName: serviceOperationName,
        mutator: { path: 'src/api/http.ts', name: 'apiFetch' },
        fetch: { includeHttpResponseReturnType: false },
      },
    },
  },
  assessment: {
    input: {
      target: '../assessment-service/openapi.json',
      filters: { tags: ['Assessments'] },
      override: { transformer: headersWithoutNull },
    },
    output: {
      mode: 'tags-split',
      target: 'src/api/assessment/endpoints',
      schemas: 'src/api/assessment/model',
      client: 'react-query',
      httpClient: 'fetch',
      baseUrl: '/api/v1',
      clean: true,
      override: {
        operationName: serviceOperationName,
        mutator: { path: 'src/api/http.ts', name: 'apiFetch' },
        fetch: { includeHttpResponseReturnType: false },
      },
    },
  },
  zod: {
    input,
    output: {
      mode: 'tags-split',
      target: 'src/api/generated/zod',
      client: 'zod',
      fileExtension: '.zod.ts',
      clean: true,
      override: { operationName },
    },
  },
})
