'use client'

import * as React from 'react'
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  LabelList,
} from 'recharts'
import {
  ArrowDownLeft,
  ArrowUpRight,
  AlertTriangle,
  ArrowLeftRight,
  Trophy,
  Flame,
  ShieldAlert,
  Clock,
  Info,
} from 'lucide-react'
import { formatChartAxisTick, formatChartQuantity } from '@/components/dashboard/chart-formatters'
import {
  CollidingDataLabel,
  useChartLabelCollision,
} from '@/components/dashboard/chart-label-collision'
import type { DigitalDisplayDataPayload } from '@/lib/digital-display/display-types'
import { DisplayKPICard } from './DisplayKPICard'
import {
  DISPLAY_CATEGORICAL_PALETTE,
  DISPLAY_GRADIENTS,
  getDisplayThemeTokens,
} from './DisplayLayout'

interface PerformanceAlertsScreenProps {
  payload: DigitalDisplayDataPayload
  isActive: boolean
}

const RANK_CHIP_STYLES = [
  'bg-[#EFF6FF] border-[#BFDBFE] text-[#1D4ED8]',
  'bg-[#F5F3FF] border-[#DDD6FE] text-[#6D28D9]',
  'bg-[#ECFEFF] border-[#A5F3FC] text-[#0E7490]',
  'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]',
  'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]',
]

export function PerformanceAlertsScreen({
  payload,
  isActive,
}: PerformanceAlertsScreenProps) {
  const tokens = getDisplayThemeTokens(payload.settings.theme)
  const top5Ref = React.useRef<HTMLDivElement>(null)
  const bnrRef = React.useRef<HTMLDivElement>(null)

  const normalKpis = payload.dashboard?.normal.kpis
  const idleKpis = payload.dashboard?.idle.kpis
  const bnr = payload.bnrOverview
  const transfers = payload.transferOverview
  const alerts = payload.stockAlerts
  const showAlerts = payload.settings.showStockAlerts

  const top5ChartData = React.useMemo(() => {
    return payload.topDeliveryFloors.map((item) => ({
      label: `#${item.rank} ${item.floorCode || item.floorName}`,
      Delivered: item.delivery,
      Received: item.received,
      rank: item.rank,
      floorName: item.floorName,
    }))
  }, [payload.topDeliveryFloors])

  const bnrChartData = React.useMemo(() => {
    return (bnr?.byFloor ?? [])
      .filter((f) => f.totalBnr > 0 || f.idleBnr > 0)
      .sort((a, b) => b.totalBnr - a.totalBnr)
      .slice(0, 8)
      .map((f) => ({
        name: f.floorCode || f.floorName,
        Regular: f.runningBnr,
        New: f.newBnr,
      }))
  }, [bnr])

  useChartLabelCollision(top5Ref, [top5ChartData, isActive, payload.settings.theme])
  useChartLabelCollision(bnrRef, [bnrChartData, isActive, payload.settings.theme])

  const hasZeroStock = (alerts?.zeroStockNormalCount ?? 0) > 0
  const hasNonMoving = (alerts?.nonMovingNormalCount ?? 0) > 0

  return (
    <div className="h-full w-full px-4 lg:px-6 2xl:px-8 py-3 2xl:py-4 flex flex-col gap-3 2xl:gap-4">
      {/* Screen Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0 rounded-2xl px-4 py-2.5 bg-gradient-to-r from-[#ECFDF5] via-[#EFF6FF] to-white border border-[#A7F3D0] border-l-4 border-l-[#10B981] shadow-[0_2px_10px_rgba(16,185,129,0.06)]">
        <div className="flex items-center gap-2.5">
          <span className="w-2 h-6 rounded-full bg-gradient-to-b from-[#10B981] to-[#3B82F6]" />
          <h2 className="font-black uppercase tracking-wider text-[#17243B] text-[clamp(16px,1.3vw,30px)]">
            MCD OPERATIONAL PERFORMANCE &amp; ALERTS
          </h2>
        </div>
        <span className="px-3 py-1 rounded-full bg-white border border-[#E2E8F0] text-[clamp(11px,0.78vw,16px)] font-bold text-[#334155] font-mono">
          Daily Performance Snapshot • {payload.businessDate}
        </span>
      </div>

      {/* A. Performance KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 2xl:gap-4 shrink-0">
        <DisplayKPICard
          label="TODAY RECEIVED"
          value={formatChartQuantity(normalKpis?.todayReceived ?? 0)}
          unit="PCS"
          subtitle={`Regular: ${formatChartQuantity(
            normalKpis?.todayRunningReceived ?? 0
          )} | New: ${formatChartQuantity(normalKpis?.todayNewReceived ?? 0)}`}
          accentClass="border-l-[#10B981]"
          valueColorClass="text-[#047857]"
          panelClass={tokens.cardClass}
          iconWrapperClass="bg-[#ECFDF5] border border-[#A7F3D0]"
          icon={<ArrowDownLeft className="w-5 h-5 text-[#059669]" />}
          compact
        />

        <DisplayKPICard
          label="TODAY DELIVERED"
          value={formatChartQuantity(normalKpis?.todayDelivery ?? 0)}
          unit="PCS"
          subtitle={`Regular: ${formatChartQuantity(
            normalKpis?.todayRunningDelivery ?? 0
          )} | New: ${formatChartQuantity(normalKpis?.todayNewDelivery ?? 0)}`}
          accentClass="border-l-[#3B82F6]"
          valueColorClass="text-[#1D4ED8]"
          panelClass={tokens.cardClass}
          iconWrapperClass="bg-[#EFF6FF] border border-[#BFDBFE]"
          icon={<ArrowUpRight className="w-5 h-5 text-[#2563EB]" />}
          compact
        />

        <DisplayKPICard
          label="TODAY BNR"
          value={formatChartQuantity(bnr?.totalNormalBnr ?? 0)}
          unit="PCS"
          subtitle={`Regular: ${formatChartQuantity(
            bnr?.runningBnr ?? 0
          )} | New: ${formatChartQuantity(bnr?.newBnr ?? 0)}${
            (bnr?.idleBnr ?? 0) > 0 ? ` • Idle: ${formatChartQuantity(bnr?.idleBnr ?? 0)}` : ''
          }`}
          gradientBackground={DISPLAY_GRADIENTS.amberToOrange}
          isDarkGradient={false}
          labelColorClass="text-[#78350F]"
          valueColorClass="text-[#17243B]"
          unitColorClass="text-[#78350F]"
          subtitleColorClass="text-[#451A03]"
          dividerClass="border-[#92400E]/20"
          badgeText="NO STOCK IMPACT"
          badgeClass="bg-white/90 text-[#9A3412] border-[#FDBA74]"
          iconWrapperClass="bg-white/80 border border-[#FDBA74]"
          icon={<Flame className="w-5 h-5 text-[#C2410C]" />}
          compact
        />

        <DisplayKPICard
          label="TODAY TRANSFER QUANTITY"
          value={formatChartQuantity(transfers?.totalTransferQty ?? 0)}
          unit="PCS"
          subtitle={`Normal: ${formatChartQuantity(
            transfers?.normalTransferQty ?? 0
          )} (${transfers?.normalTransferCount ?? 0} ops)${
            (transfers?.idleTransferQty ?? 0) > 0
              ? ` • Idle: ${formatChartQuantity(transfers?.idleTransferQty ?? 0)}`
              : ''
          }`}
          accentClass="border-l-[#06B6D4]"
          valueColorClass="text-[#0E7490]"
          panelClass={tokens.cardClass}
          badgeText="DEDUPLICATED"
          badgeClass="bg-[#ECFEFF] text-[#0E7490] border-[#A5F3FC]"
          iconWrapperClass="bg-[#ECFEFF] border border-[#A5F3FC]"
          icon={<ArrowLeftRight className="w-5 h-5 text-[#0891B2]" />}
          compact
        />
      </div>

      {/* B, C, D Analytical Panels */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3 2xl:gap-4">
        {/* B. Top Five Floors by Delivery */}
        <div
          className={`${
            showAlerts ? 'lg:col-span-5' : 'lg:col-span-6'
          } ${tokens.cardClass} p-3 lg:p-4 2xl:p-5 flex flex-col min-h-0`}
        >
          <div className="flex items-center justify-between gap-2 mb-2 shrink-0">
            <h3 className="font-extrabold uppercase tracking-wide text-[#17243B] text-[clamp(13px,1vw,22px)] flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-[#FEF3C7] border border-[#FDE68A] text-[#D97706]">
                <Trophy className="w-4 h-4" />
              </span>
              <span>TOP 5 FLOORS BY DELIVERY</span>
            </h3>
            <span className="px-2.5 py-0.5 rounded-full bg-[#EFF6FF] border border-[#BFDBFE] text-[11px] 2xl:text-xs font-extrabold text-[#1D4ED8] uppercase">
              NORMAL NEEDLE
            </span>
          </div>

          <div ref={top5Ref} className="flex-1 min-h-[200px] w-full">
            {top5ChartData.length === 0 ||
            top5ChartData.every((d) => d.Delivered === 0) ? (
              <div className="h-full flex items-center justify-center text-[#475569] text-sm font-semibold border border-dashed border-[#CBD5E1] bg-[#F8FAFC] rounded-xl">
                No Normal needle deliveries recorded for {payload.businessDate}
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={top5ChartData}
                  layout="vertical"
                  margin={{ top: 10, right: 86, left: 10, bottom: 10 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    horizontal={false}
                    stroke={tokens.gridLine}
                  />
                  <XAxis
                    type="number"
                    tick={{ fill: tokens.axisTick, fontSize: 12, fontWeight: 600 }}
                    tickFormatter={formatChartAxisTick}
                    axisLine={{ stroke: tokens.gridLine }}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="label"
                    width={118}
                    tick={{ fill: tokens.axisTick, fontSize: 13, fontWeight: 800 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Bar
                    dataKey="Delivered"
                    radius={[0, 8, 8, 0]}
                    maxBarSize={32}
                    isAnimationActive={false}
                  >
                    {top5ChartData.map((entry, idx) => (
                      <Cell
                        key={entry.label}
                        fill={DISPLAY_CATEGORICAL_PALETTE[idx % DISPLAY_CATEGORICAL_PALETTE.length]}
                      />
                    ))}
                    <LabelList
                      dataKey="Delivered"
                      content={
                        <CollidingDataLabel
                          orientation="horizontal"
                          fill="#17243B"
                          haloColor={tokens.chartHaloColor}
                          fontSize={13}
                          offset={8}
                          leaderColor="#2563EB"
                        />
                      }
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>

          {/* Compact Ranking Chips */}
          {payload.topDeliveryFloors.length > 0 && (
            <div className="grid grid-cols-5 gap-1.5 pt-2.5 border-t border-[#E2E8F0] shrink-0">
              {payload.topDeliveryFloors.map((f, idx) => (
                <div
                  key={f.floorId}
                  className={`px-2 py-1.5 rounded-xl border text-center ${
                    RANK_CHIP_STYLES[idx % RANK_CHIP_STYLES.length]
                  }`}
                >
                  <span className="block text-[10px] font-black truncate">
                    #{f.rank} {f.floorCode || f.floorName}
                  </span>
                  <span className="font-mono font-extrabold text-xs text-[#17243B]">
                    {formatChartQuantity(f.delivery)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* C. BNR Overview */}
        <div
          className={`${
            showAlerts ? 'lg:col-span-4' : 'lg:col-span-6'
          } ${tokens.cardClass} border-t-4 border-t-[#F97316] p-3 lg:p-4 2xl:p-5 flex flex-col min-h-0`}
        >
          <div className="flex items-center justify-between gap-2 mb-2 shrink-0">
            <h3 className="font-extrabold uppercase tracking-wide text-[#17243B] text-[clamp(13px,1vw,22px)] flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-[#FFF7ED] border border-[#FED7AA] text-[#EA580C]">
                <Flame className="w-4 h-4" />
              </span>
              <span>BNR OVERVIEW</span>
            </h3>
            {(bnr?.idleBnr ?? 0) > 0 && (
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]">
                Idle BNR: {formatChartQuantity(bnr?.idleBnr ?? 0)}
              </span>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2 mb-2.5 shrink-0">
            <div className="rounded-xl bg-[#FFF7ED] border border-[#FED7AA] border-l-4 border-l-[#F97316] p-2.5">
              <span className="block text-[10px] uppercase font-bold text-[#9A3412]">
                TOTAL NORMAL BNR
              </span>
              <span className="font-mono font-black text-[#C2410C] text-[clamp(18px,1.35vw,28px)]">
                {formatChartQuantity(bnr?.totalNormalBnr ?? 0)}
              </span>
            </div>
            <div className="rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] border-l-4 border-l-[#2563EB] p-2.5">
              <span className="block text-[10px] uppercase font-bold text-[#1E40AF]">
                REGULAR BNR
              </span>
              <span className="font-mono font-black text-[#1D4ED8] text-[clamp(18px,1.35vw,28px)]">
                {formatChartQuantity(bnr?.runningBnr ?? 0)}
              </span>
            </div>
            <div className="rounded-xl bg-[#F5F3FF] border border-[#DDD6FE] border-l-4 border-l-[#8B5CF6] p-2.5">
              <span className="block text-[10px] uppercase font-bold text-[#5B21B6]">
                NEW BNR
              </span>
              <span className="font-mono font-black text-[#6D28D9] text-[clamp(18px,1.35vw,28px)]">
                {formatChartQuantity(bnr?.newBnr ?? 0)}
              </span>
            </div>
          </div>

          <div ref={bnrRef} className="flex-1 min-h-[160px] w-full">
            {bnrChartData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-[#475569] text-sm font-semibold border border-dashed border-[#CBD5E1] bg-[#F8FAFC] rounded-xl">
                Zero BNR records logged on {payload.businessDate}
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={bnrChartData}
                  margin={{ top: 28, right: 12, left: 0, bottom: 8 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke={tokens.gridLine}
                  />
                  <XAxis
                    dataKey="name"
                    tick={{ fill: tokens.axisTick, fontSize: 12, fontWeight: 700 }}
                    axisLine={{ stroke: tokens.gridLine }}
                    tickLine={false}
                  />
                  <YAxis
                    width={46}
                    tick={{ fill: tokens.axisTick, fontSize: 11, fontWeight: 600 }}
                    tickFormatter={formatChartAxisTick}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Bar
                    dataKey="Regular"
                    fill="#F97316"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={26}
                    isAnimationActive={false}
                  >
                    <LabelList
                      dataKey="Regular"
                      content={
                        <CollidingDataLabel
                          orientation="vertical"
                          fill="#C2410C"
                          haloColor={tokens.chartHaloColor}
                          fontSize={11}
                          offset={6}
                          leaderColor="#F97316"
                        />
                      }
                    />
                  </Bar>
                  <Bar
                    dataKey="New"
                    fill="#8B5CF6"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={26}
                    isAnimationActive={false}
                  >
                    <LabelList
                      dataKey="New"
                      content={
                        <CollidingDataLabel
                          orientation="vertical"
                          fill="#6D28D9"
                          haloColor={tokens.chartHaloColor}
                          fontSize={11}
                          offset={6}
                          leaderColor="#8B5CF6"
                        />
                      }
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* D. Stock Alerts Panel */}
        {showAlerts && (
          <div
            className={`lg:col-span-3 ${tokens.cardClass} border-t-4 ${
              hasZeroStock ? 'border-t-[#DC2626]' : 'border-t-[#10B981]'
            } p-3 lg:p-4 2xl:p-5 flex flex-col gap-2.5 min-h-0`}
          >
            <div className="flex items-center justify-between gap-2 shrink-0">
              <h3 className="font-extrabold uppercase tracking-wide text-[#17243B] text-[clamp(13px,1vw,22px)] flex items-center gap-2">
                <span
                  className={`p-1.5 rounded-lg border ${
                    hasZeroStock
                      ? 'bg-[#FEF2F2] border-[#FECACA] text-[#DC2626]'
                      : 'bg-[#ECFDF5] border-[#A7F3D0] text-[#059669]'
                  }`}
                >
                  <ShieldAlert className="w-4 h-4" />
                </span>
                <span>STOCK ALERTS</span>
              </h3>
              {(idleKpis?.todayDelivery ?? 0) > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-[#F0FDFA] border border-[#99F6E4] text-[10px] font-bold text-[#0F766E]">
                  Idle Active
                </span>
              )}
            </div>

            {/* Zero Stock Items */}
            <div
              className={`rounded-xl border p-3 flex flex-col gap-1 ${
                hasZeroStock
                  ? 'bg-[#FEF2F2] border-[#FECACA]'
                  : 'bg-[#ECFDF5] border-[#A7F3D0]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-[clamp(11px,0.8vw,16px)] font-extrabold uppercase flex items-center gap-1.5 ${
                    hasZeroStock ? 'text-[#991B1B]' : 'text-[#065F46]'
                  }`}
                >
                  <AlertTriangle
                    className={`w-4 h-4 ${
                      hasZeroStock ? 'text-[#DC2626]' : 'text-[#059669]'
                    }`}
                  />
                  <span>Zero Stock Items</span>
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-white text-[#0F766E] border border-[#99F6E4]">
                  Idle: {formatChartQuantity(alerts?.zeroStockIdleCount ?? 0)}
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span
                  className={`font-mono font-black text-[clamp(24px,1.9vw,40px)] leading-tight ${
                    hasZeroStock ? 'text-[#DC2626]' : 'text-[#047857]'
                  }`}
                >
                  {formatChartQuantity(alerts?.zeroStockNormalCount ?? 0)}
                </span>
                <span className="text-xs text-[#334155] font-semibold">
                  / {formatChartQuantity(alerts?.totalAssignedNormalPairs ?? 0)} Normal floor-items
                </span>
              </div>
              {alerts && alerts.topZeroStockFloors.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {alerts.topZeroStockFloors.slice(0, 4).map((f) => (
                    <span
                      key={f.floorId}
                      className="px-2 py-0.5 rounded-md bg-white text-[10px] font-mono font-bold text-[#991B1B] border border-[#FCA5A5]"
                    >
                      {f.floorCode || f.floorName}: {f.normalZeroCount}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Low Stock Items (Honest Unconfigured Threshold State) */}
            <div className="rounded-xl bg-[#F8FAFC] border border-[#CBD5E1] p-3 flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[clamp(11px,0.8vw,16px)] font-extrabold uppercase text-[#1E293B] flex items-center gap-1.5">
                  <Info className="w-4 h-4 text-[#2563EB]" />
                  <span>Low Stock Items</span>
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-white text-[#475569] border border-[#CBD5E1]">
                  UNCONFIGURED
                </span>
              </div>
              <span className="font-extrabold italic text-[#1D4ED8] text-[clamp(14px,1vw,22px)]">
                {alerts?.lowStockStatusLabel || 'Threshold Not Configured'}
              </span>
              <span className="text-[11px] text-[#475569]">
                No minimum reorder threshold defined in Needle Master catalogs.
              </span>
            </div>

            {/* Non-Moving Items (>= 60 Days) */}
            <div
              className={`rounded-xl border p-3 flex-1 flex flex-col justify-between gap-1 ${
                hasNonMoving
                  ? 'bg-[#FFFBEB] border-[#FDE68A]'
                  : 'bg-[#ECFDF5] border-[#A7F3D0]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-[clamp(11px,0.8vw,16px)] font-extrabold uppercase flex items-center gap-1.5 ${
                    hasNonMoving ? 'text-[#92400E]' : 'text-[#065F46]'
                  }`}
                >
                  <Clock
                    className={`w-4 h-4 ${
                      hasNonMoving ? 'text-[#D97706]' : 'text-[#059669]'
                    }`}
                  />
                  <span>Non-Moving (60+ Days)</span>
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-white text-[#0F766E] border border-[#99F6E4]">
                  Idle: {formatChartQuantity(alerts?.nonMovingIdleCount ?? 0)}
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span
                  className={`font-mono font-black text-[clamp(24px,1.9vw,40px)] leading-tight ${
                    hasNonMoving ? 'text-[#B45309]' : 'text-[#047857]'
                  }`}
                >
                  {formatChartQuantity(alerts?.nonMovingNormalCount ?? 0)}
                </span>
                <span className="text-xs text-[#334155] font-semibold">
                  Normal items ({formatChartQuantity(alerts?.nonMovingTotalStockNormal ?? 0)} PCS)
                </span>
              </div>
              <span className="text-[11px] text-[#475569]">
                Stock &gt; 0 with zero qualifying movement in 60+ days (BNR excluded).
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
