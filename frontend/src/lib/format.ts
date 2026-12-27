import { differenceInCalendarDays, differenceInYears, format, parseISO } from 'date-fns'
import { enGB, fr } from 'date-fns/locale'

const tag = (language: string) => (language.startsWith('en') ? 'en-GB' : 'fr-FR')

export function formatMoney(value: number, language = 'fr'): string {
  return new Intl.NumberFormat(tag(language), { style: 'currency', currency: 'EUR' }).format(value)
}

export function formatDate(value: string | Date, language = 'fr'): string {
  const date = typeof value === 'string' ? parseISO(value) : value
  return format(date, 'd MMMM yyyy', { locale: language.startsWith('en') ? enGB : fr })
}

export function formatShortDate(value: string | Date, language = 'fr'): string {
  const date = typeof value === 'string' ? parseISO(value) : value
  return format(date, 'dd/MM/yyyy', { locale: language.startsWith('en') ? enGB : fr })
}

export function formatPercent(value: number, language = 'fr', signed = false): string {
  return new Intl.NumberFormat(tag(language), {
    style: 'percent',
    maximumFractionDigits: 0,
    signDisplay: signed ? 'exceptZero' : 'auto',
  }).format(value)
}

export function formatCoefficient(value: number, language = 'fr'): string {
  return new Intl.NumberFormat(tag(language), { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)
}

export function ageOn(birthDate: string, today = new Date()): number {
  return differenceInYears(today, parseISO(birthDate))
}

export function daysBetween(from: string | Date, to: string | Date): number {
  const start = typeof from === 'string' ? parseISO(from) : from
  const end = typeof to === 'string' ? parseISO(to) : to
  return differenceInCalendarDays(end, start)
}
