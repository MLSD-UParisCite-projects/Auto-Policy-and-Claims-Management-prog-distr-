import type { FraudLevel } from '@/api/assessment/model'
import type { ClaimStatus } from '@/api/generated/model'

import { CalibrationChart, DailyClaimsChart, FraudDistribution, StatusDistribution } from './charts'
import type { CalibrationPoint, DayRow } from './stats'

interface Props {
  rows: DayRow[]
  counts: Partial<Record<ClaimStatus, number>>
  fraud: Record<FraudLevel | 'NONE', number> | null
  points: CalibrationPoint[]
}

export default function DashboardCharts({ rows, counts, fraud, points }: Props) {
  return (
    <>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <DailyClaimsChart rows={rows} />
        <div className="space-y-6">
          <StatusDistribution counts={counts} />
          {fraud && <FraudDistribution counts={fraud} />}
        </div>
      </div>
      <CalibrationChart points={points} />
    </>
  )
}
