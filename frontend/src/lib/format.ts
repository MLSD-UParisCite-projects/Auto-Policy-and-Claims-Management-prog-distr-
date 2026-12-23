import { format, parseISO } from 'date-fns'
import { enGB, fr } from 'date-fns/locale'

const tag = (language: string) => (language.startsWith('en') ? 'en-GB' : 'fr-FR')

export function formatMoney(value: number, language = 'fr'): string {
  return new Intl.NumberFormat(tag(language), { style: 'currency', currency: 'EUR' }).format(value)
}

export function formatDate(value: string | Date, language = 'fr'): string {
  const date = typeof value === 'string' ? parseISO(value) : value
  return format(date, 'd MMMM yyyy', { locale: language.startsWith('en') ? enGB : fr })
}
