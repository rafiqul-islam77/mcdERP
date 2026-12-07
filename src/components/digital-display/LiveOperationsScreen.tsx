'use client'

import * as React from 'react'
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Legend,
  LabelList,
} from 'recharts'
import {
  Store,
  Users,
  ArrowDownLeft,
  ArrowUpRight,
  CalendarArrowDown,
  CalendarArrowUp,
  Layers,
  Boxes,
  Activity,
} from 'lucide-react'
import { formatChartAxisTick, formatChartQuantity } from '@/components/dashboard/chart-formatters'
import {
  CollidingDataLabel,
  useChartLabelCollision,
} from '@/components/dashboard/chart-label-collision'
import type { DigitalDisplayDataPayload } from '@/lib/digital-display/display-types'
import { DisplayKPICard } from './DisplayKPICard'
import { getDisplayThemeTokens } from './DisplayLayout'

interface LiveOperationsScreenProps {
  payload: DigitalDisplayDataPayload
  isActive: boolean
}

export function LiveOperationsScreen({
  payload,
  isActive,
}: LiveOperationsScreenProps) {
  const tokens = getDisplayThemeTokens(payload.settings.theme)
  const chartContainerRef = React.useRef<HTMLDivElement>(null)

  const dashboard = payload.dashboard
  const facility = dashboard?.facilityKpis
  const normal = dashboard?.normal

  const chartData = React.useMemo(() => {
    const items = normal?.dailyActivity.combined.items ?? []
    return items.map((item) => ({
      name: item.floorCode || item.floorName,
      fullName: item.floorName,
      Received: item.received,
      Delivered: item.delivery,
    }))
  }, [normal])

  useChartLabelCollision(chartContainerRef, [chartData, isActive, payload.settings.theme])

  const kpis = normal?.kpis
  const hasChartData = chartData.some((d) => d.Received > 0 || d.Delivered > 0)

  return (
    <div className="h-full w-full px-4 lg:px-6 2xl:px-8 py-3 2xl:py-5 flex flex-col gap-3 2xl:gap-5">
      {/* Section Heading */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5">
          <span className="w-2 h-7 rounded-full bg-emerald-400" />
          <h2 className="font-black uppercase tracking-wider text-white text-[clamp(16px,1.35vw,32px)]">
            LIVE DAILY OPERATIONS — NORMAL NEEDLE
          </h2>
          <span className="px-2.5 py-0.5 rounded-full text-[clamp(10px,0.7vw,14px)] font-bold uppercase bg-blue-500/20 text-blue-300 border border-blue-400/30">
            REGULAR + NEW (EXCLUDES IDLE)
          </span>
        </div>
        <span className="text-[clamp(11px,0.8vw,17px)] font-semibold text-slate-300 font-mono">
          Business Date: {payload.businessDate} • Month: {payload.businessMonthLabel}
        </span>
      </div>

      {/* A. 6 Top Operational KPI Cards (3x2 Grid) */}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 2xl:gap-4 shrink-0">
        <DisplayKPICard
          label="TOTAL NEEDLE BOOTH"
          value={
            facility?.needleBoothCount !== null && facility?.needleBoothCount !== undefined
              ? formatChartQuantity(facility.needleBoothCount)
              : 'Not Available'
          }
          unit="BOOTHS"
          subtitle="Configured Facility Distribution Booths"
          accentClass="border-l-sky-400"
          valueColorClass="text-sky-300"
          panelClass={tokens.panelBg}
          icon={<Store className="w-5 h-5 2xl:w-6 2xl:h-6 text-sky-400" />}
          compact
        />

        <DisplayKPICard
          label="TOTAL MANPOWER"
          value={
            facility?.manpowerCount !== null && facility?.manpowerCount !== undefined
              ? formatChartQuantity(facility.manpowerCount)
              : 'Not Available'
          }
          unit="STAFF"
          subtitle="Configured MCD Needle Section Manpower"
          accentClass="border-l-cyan-400"
          valueColorClass="text-cyan-300"
          panelClass={tokens.panelBg}
          icon={<Users className="w-5 h-5 2xl:w-6 2xl:h-6 text-cyan-400" />}
          compact
        />

        <DisplayKPICard
          label="TODAY RECEIVED"
          value={formatChartQuantity(kpis?.todayReceived ?? 0)}
          unit="PCS"
          subtitle={`Regular: ${formatChartQuantity(
            kpis?.todayRunningReceived ?? 0
          )} | New: ${formatChartQuantity(kpis?.todayNewReceived ?? 0)}`}
          accentClass="border-l-emerald-500"
          valueColorClass="text-emerald-400"
          panelClass={tokens.panelBg}
          icon={<ArrowDownLeft className="w-5 h-5 2xl:w-6 2xl:h-6 text-emerald-400" />}
          compact
        />

        <DisplayKPICard
          label="TODAY DELIVERED"
          value={formatChartQuantity(kpis?.todayDelivery ?? 0)}
          unit="PCS"
          subtitle={`Regular: ${formatChartQuantity(
            kpis?.todayRunningDelivery ?? 0
          )} | New: ${formatChartQuantity(kpis?.todayNewDelivery ?? 0)}`}
          accentClass="border-l-blue-500"
          valueColorClass="text-blue-400"
          panelClass={tokens.panelBg}
          icon={<ArrowUpRight className="w-5 h-5 2xl:w-6 2xl:h-6 text-blue-400" />}
          compact
        />

        <DisplayKPICard
          label="MONTHLY RECEIVED"
          value={formatChartQuantity(kpis?.monthlyReceived ?? 0)}
          unit="PCS"
          subtitle={`Regular: ${formatChartQuantity(
            kpis?.monthlyRunningReceived ?? 0
          )} | New: ${formatChartQuantity(kpis?.monthlyNewReceived ?? 0)}`}
          accentClass="border-l-teal-400"
          valueColorClass="text-teal-300"
          panelClass={tokens.panelBg}
          icon={<CalendarArrowDown className="w-5 h-5 2xl:w-6 2xl:h-6 text-teal-400" />}
          compact
        />

        <DisplayKPICard
          label="MONTHLY DELIVERED"
          value={formatChartQuantity(kpis?.monthlyDelivery ?? 0)}
          unit="PCS"
          subtitle={`Regular: ${formatChartQuantity(
            kpis?.monthlyRunningDelivery ?? 0
          )} | New: ${formatChartQuantity(kpis?.monthlyNewDelivery ?? 0)}`}
          accentClass="border-l-indigo-400"
          valueColorClass="text-indigo-300"
          panelClass={tokens.panelBg}
          icon={<CalendarArrowUp className="w-5 h-5 2xl:w-6 2xl:h-6 text-indigo-400" />}
          compact
        />
      </div>

      {/* B. Large Floor-wise Receive & Delivery Bar Chart */}
      <div
        className={`flex-1 min-h-[260px] rounded-xl ${tokens.panelBg} p-3 lg:p-4 2xl:p-6 flex flex-col`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2 shrink-0">
          <div className="flex items-center gap-2">
            <Activity className="w-5 h-5 text-emerald-400" />
            <h3 className="font-extrabold uppercase tracking-wide text-white text-[clamp(14px,1.1vw,26px)]">
              DAILY FLOOR-WISE RECEIVE &amp; DELIVERY (NORMAL NEEDLE)
            </h3>
          </div>
          <div className="flex items-center gap-4 text-[clamp(11px,0.8vw,16px)] font-bold">
            <span className="inline-flex items-center gap-1.5 text-emerald-300">
              <span className="w-3 h-3 rounded-sm bg-[#10B981]" />
              <span>Received (PCS)</span>
            </span>
            <span className="inline-flex items-center gap-1.5 text-blue-300">
              <span className="w-3 h-3 rounded-sm bg-[#3B82F6]" />
              <span>Delivered (PCS)</span>
            </span>
          </div>
        </div>

        <div ref={chartContainerRef} className="flex-1 min-h-[200px] w-full">
          {!hasChartData ? (
            <div className="h-full w-full flex items-center justify-center rounded-lg border border-dashed border-slate-700 text-slate-400 font-semibold text-[clamp(14px,1vw,22px)]">
              No floor-wise Normal needle activity recorded for {payload.businessDate}
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                barGap={6}
                barCategoryGap="20%"
                margin={{ top: 36, right: 20, left: 10, bottom: 16 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke={tokens.gridLine}
                />
                <XAxis
                  dataKey="name"
                  tick={{ fill: tokens.axisTick, fontSize: 13, fontWeight: 700 }}
                  interval={0}
                  axisLine={{ stroke: tokens.gridLine }}
                  tickLine={false}
                />
                <YAxis
                  width={68}
                  tick={{ fill: tokens.axisTick, fontSize: 12, fontWeight: 600 }}
                  tickFormatter={formatChartAxisTick}
                  axisLine={false}
                  tickLine={false}
                />
                <Legend wrapperStyle={{ display: 'none' }} />
                <Bar
                  dataKey="Received"
                  fill="#10B981"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={36}
                  isAnimationActive={false}
                >
                  <LabelList
                    dataKey="Received"
                    content={
                      <CollidingDataLabel
                        orientation="vertical"
                        fill="#6EE7B7"
                        haloColor={tokens.chartHaloColor}
                        fontSize={12}
                        offset={7}
                        leaderColor="#10B981"
                      />
                    }
                  />
                </Bar>
                <Bar
                  dataKey="Delivered"
                  fill="#3B82F6"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={36}
                  isAnimationActive={false}
                >
                  <LabelList
                    dataKey="Delivered"
                    content={
                      <CollidingDataLabel
                        orientation="vertical"
                        fill="#93C5FD"
                        haloColor={tokens.chartHaloColor}
                        fontSize={12}
                        offset={7}
                        leaderColor="#3B82F6"
                      />
                    }
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* C. Current Normal Stock Summary Row */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 2xl:gap-4 shrink-0">
        <DisplayKPICard
          label="REGULAR STOCK"
          value={formatChartQuantity(kpis?.runningStock ?? 0)}
          unit="PCS"
          subtitle={`Regular Needle Closing Balance (${payload.businessDate})`}
          accentClass="border-l-blue-600"
          valueColorClass="text-blue-400"
          panelClass={tokens.panelBg}
          badgeText="REGULAR"
          badgeClass="bg-blue-600/25 text-blue-300 border-blue-500/40"
          icon={<Layers className="w-5 h-5 2xl:w-6 2xl:h-6 text-blue-400" />}
          compact
        />

        <DisplayKPICard
          label="NEW STOCK"
          value={formatChartQuantity(kpis?.newStock ?? 0)}
          unit="PCS"
          subtitle={`New Needle Closing Balance (${payload.businessDate})`}
          accentClass="border-l-purple-500"
          valueColorClass="text-purple-400"
          panelClass={tokens.panelBg}
          badgeText="NEW"
          badgeClass="bg-purple-600/25 text-purple-300 border-purple-500/40"
          icon={<Layers className="w-5 h-5 2xl:w-6 2xl:h-6 text-purple-400" />}
          compact
        />

        <DisplayKPICard
          label="TOTAL NORMAL STOCK"
          value={formatChartQuantity(kpis?.totalNormalStock ?? 0)}
          unit="PCS"
          subtitle="Combined Normal Needle Stock (Regular + New)"
          accentClass="border-l-amber-400"
          valueColorClass="text-amber-300"
          panelClass={tokens.panelBg}
          badgeText="NORMAL TOTAL"
          badgeClass="bg-amber-500/20 text-amber-300 border-amber-400/40"
          icon={<Boxes className="w-5 h-5 2xl:w-6 2xl:h-6 text-amber-300" />}
          compact
        />
      </div>
    </div>
  )
}
