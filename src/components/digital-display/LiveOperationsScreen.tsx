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
import { DISPLAY_GRADIENTS, getDisplayThemeTokens } from './DisplayLayout'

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
    <div className="h-full w-full px-4 lg:px-6 2xl:px-8 py-3 2xl:py-4 flex flex-col gap-3 2xl:gap-4">
      {/* Section Heading Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0 rounded-2xl px-4 py-2.5 bg-gradient-to-r from-[#EFF6FF] via-[#F5F3FF] to-white border border-[#DBEAFE] border-l-4 border-l-[#2563EB] shadow-[0_2px_10px_rgba(37,99,235,0.06)]">
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="w-2 h-6 rounded-full bg-gradient-to-b from-[#2563EB] to-[#8B5CF6]" />
          <h2 className="font-black uppercase tracking-wider text-[#17243B] text-[clamp(16px,1.3vw,30px)]">
            LIVE DAILY OPERATIONS — NORMAL NEEDLE
          </h2>
          <span className="px-3 py-0.5 rounded-full text-[clamp(10px,0.7vw,14px)] font-extrabold uppercase bg-white text-[#1D4ED8] border border-[#BFDBFE] shadow-2xs">
            REGULAR + NEW (EXCLUDES IDLE)
          </span>
        </div>
        <span className="px-3 py-1 rounded-full bg-white border border-[#E2E8F0] text-[clamp(11px,0.78vw,16px)] font-bold text-[#334155] font-mono">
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
          gradientBackground={DISPLAY_GRADIENTS.blueToPurple}
          isDarkGradient
          iconWrapperClass="bg-white/20 border border-white/25"
          icon={<Store className="w-5 h-5 2xl:w-6 2xl:h-6 text-white" />}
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
          gradientBackground={DISPLAY_GRADIENTS.purpleToPink}
          isDarkGradient
          iconWrapperClass="bg-white/20 border border-white/25"
          icon={<Users className="w-5 h-5 2xl:w-6 2xl:h-6 text-white" />}
          compact
        />

        <DisplayKPICard
          label="TODAY RECEIVED"
          value={formatChartQuantity(kpis?.todayReceived ?? 0)}
          unit="PCS"
          subtitle={`Regular: ${formatChartQuantity(
            kpis?.todayRunningReceived ?? 0
          )} | New: ${formatChartQuantity(kpis?.todayNewReceived ?? 0)}`}
          accentClass="border-l-[#10B981]"
          valueColorClass="text-[#047857]"
          panelClass={tokens.cardClass}
          iconWrapperClass="bg-[#ECFDF5] border border-[#A7F3D0]"
          icon={<ArrowDownLeft className="w-5 h-5 2xl:w-6 2xl:h-6 text-[#059669]" />}
          compact
        />

        <DisplayKPICard
          label="TODAY DELIVERED"
          value={formatChartQuantity(kpis?.todayDelivery ?? 0)}
          unit="PCS"
          subtitle={`Regular: ${formatChartQuantity(
            kpis?.todayRunningDelivery ?? 0
          )} | New: ${formatChartQuantity(kpis?.todayNewDelivery ?? 0)}`}
          accentClass="border-l-[#3B82F6]"
          valueColorClass="text-[#1D4ED8]"
          panelClass={tokens.cardClass}
          iconWrapperClass="bg-[#EFF6FF] border border-[#BFDBFE]"
          icon={<ArrowUpRight className="w-5 h-5 2xl:w-6 2xl:h-6 text-[#2563EB]" />}
          compact
        />

        <DisplayKPICard
          label="MONTHLY RECEIVED"
          value={formatChartQuantity(kpis?.monthlyReceived ?? 0)}
          unit="PCS"
          subtitle={`Regular: ${formatChartQuantity(
            kpis?.monthlyRunningReceived ?? 0
          )} | New: ${formatChartQuantity(kpis?.monthlyNewReceived ?? 0)}`}
          accentClass="border-l-[#06B6D4]"
          valueColorClass="text-[#0E7490]"
          panelClass={tokens.cardClass}
          iconWrapperClass="bg-[#ECFEFF] border border-[#A5F3FC]"
          icon={<CalendarArrowDown className="w-5 h-5 2xl:w-6 2xl:h-6 text-[#0891B2]" />}
          compact
        />

        <DisplayKPICard
          label="MONTHLY DELIVERED"
          value={formatChartQuantity(kpis?.monthlyDelivery ?? 0)}
          unit="PCS"
          subtitle={`Regular: ${formatChartQuantity(
            kpis?.monthlyRunningDelivery ?? 0
          )} | New: ${formatChartQuantity(kpis?.monthlyNewDelivery ?? 0)}`}
          accentClass="border-l-[#F97316]"
          valueColorClass="text-[#C2410C]"
          panelClass={tokens.cardClass}
          iconWrapperClass="bg-[#FFF7ED] border border-[#FED7AA]"
          icon={<CalendarArrowUp className="w-5 h-5 2xl:w-6 2xl:h-6 text-[#EA580C]" />}
          compact
        />
      </div>

      {/* B. Large Floor-wise Receive & Delivery Bar Chart */}
      <div
        className={`flex-1 min-h-[250px] ${tokens.cardClass} p-3 lg:p-4 2xl:p-6 flex flex-col`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2 shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="p-1.5 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-[#2563EB]">
              <Activity className="w-5 h-5" />
            </span>
            <h3 className="font-extrabold uppercase tracking-wide text-[#17243B] text-[clamp(14px,1.1vw,26px)]">
              DAILY FLOOR-WISE RECEIVE &amp; DELIVERY (NORMAL NEEDLE)
            </h3>
          </div>
          <div className="flex items-center gap-2.5 text-[clamp(11px,0.78vw,15px)] font-extrabold">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#ECFDF5] border border-[#A7F3D0] text-[#047857]">
              <span className="w-3 h-3 rounded-sm bg-[#10B981]" />
              <span>Received (PCS)</span>
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#EFF6FF] border border-[#BFDBFE] text-[#1D4ED8]">
              <span className="w-3 h-3 rounded-sm bg-[#3B82F6]" />
              <span>Delivered (PCS)</span>
            </span>
          </div>
        </div>

        <div ref={chartContainerRef} className="flex-1 min-h-[195px] w-full">
          {!hasChartData ? (
            <div className="h-full w-full flex items-center justify-center rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] text-[#475569] font-semibold text-[clamp(14px,1vw,22px)]">
              No floor-wise Normal needle activity recorded for {payload.businessDate}
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                barGap={6}
                barCategoryGap="20%"
                margin={{ top: 38, right: 20, left: 10, bottom: 14 }}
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
                  radius={[7, 7, 0, 0]}
                  maxBarSize={36}
                  isAnimationActive={false}
                >
                  <LabelList
                    dataKey="Received"
                    content={
                      <CollidingDataLabel
                        orientation="vertical"
                        fill="#047857"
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
                  radius={[7, 7, 0, 0]}
                  maxBarSize={36}
                  isAnimationActive={false}
                >
                  <LabelList
                    dataKey="Delivered"
                    content={
                      <CollidingDataLabel
                        orientation="vertical"
                        fill="#1D4ED8"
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
          accentClass="border-l-[#2563EB]"
          valueColorClass="text-[#1D4ED8]"
          panelClass={tokens.pastelBlueCardClass}
          badgeText="REGULAR"
          badgeClass="bg-white/95 text-[#1D4ED8] border-[#BFDBFE]"
          iconWrapperClass="bg-white border border-[#BFDBFE]"
          icon={<Layers className="w-5 h-5 2xl:w-6 2xl:h-6 text-[#2563EB]" />}
          compact
        />

        <DisplayKPICard
          label="NEW STOCK"
          value={formatChartQuantity(kpis?.newStock ?? 0)}
          unit="PCS"
          subtitle={`New Needle Closing Balance (${payload.businessDate})`}
          accentClass="border-l-[#8B5CF6]"
          valueColorClass="text-[#6D28D9]"
          panelClass={tokens.pastelPurpleCardClass}
          badgeText="NEW"
          badgeClass="bg-white/95 text-[#6D28D9] border-[#DDD6FE]"
          iconWrapperClass="bg-white border border-[#DDD6FE]"
          icon={<Layers className="w-5 h-5 2xl:w-6 2xl:h-6 text-[#8B5CF6]" />}
          compact
        />

        <DisplayKPICard
          label="TOTAL NORMAL STOCK"
          value={formatChartQuantity(kpis?.totalNormalStock ?? 0)}
          unit="PCS"
          subtitle="Combined Normal Needle Stock (Regular + New)"
          gradientBackground={DISPLAY_GRADIENTS.indigoDeep}
          isDarkGradient
          badgeText="NORMAL TOTAL"
          iconWrapperClass="bg-white/20 border border-white/25"
          icon={<Boxes className="w-5 h-5 2xl:w-6 2xl:h-6 text-white" />}
          compact
        />
      </div>
    </div>
  )
}
