'use client'

import * as React from 'react'
import {
  ResponsiveContainer,
  BarChart,
  Bar,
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
import { getDisplayThemeTokens } from './DisplayLayout'

interface PerformanceAlertsScreenProps {
  payload: DigitalDisplayDataPayload
  isActive: boolean
}

export function PerformanceAlertsScreen({
  payload,
  isActive,
}: PerformanceAlertsScreenProps) {
  const tokens = getDisplayThemeTokens(payload.settings.theme)
  const top5Ref = React.useRef<HTMLDivElement>(null)
  const bnrRef = React.useRef<HTMLDivElement>(null)
  const uid = React.useId().replace(/:/g, '')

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

  return (
    <div className="h-full w-full px-4 lg:px-6 2xl:px-8 py-3 2xl:py-5 flex flex-col gap-3 2xl:gap-4">
      {/* Screen Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5">
          <span className="w-2 h-7 rounded-full bg-orange-500" />
          <h2 className="font-black uppercase tracking-wider text-white text-[clamp(16px,1.35vw,32px)]">
            MCD OPERATIONAL PERFORMANCE &amp; ALERTS
          </h2>
        </div>
        <span className="text-[clamp(11px,0.8vw,17px)] font-semibold text-slate-300 font-mono">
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
          accentClass="border-l-emerald-500"
          valueColorClass="text-emerald-400"
          panelClass={tokens.panelBg}
          icon={<ArrowDownLeft className="w-5 h-5 text-emerald-400" />}
          compact
        />

        <DisplayKPICard
          label="TODAY DELIVERED"
          value={formatChartQuantity(normalKpis?.todayDelivery ?? 0)}
          unit="PCS"
          subtitle={`Regular: ${formatChartQuantity(
            normalKpis?.todayRunningDelivery ?? 0
          )} | New: ${formatChartQuantity(normalKpis?.todayNewDelivery ?? 0)}`}
          accentClass="border-l-blue-500"
          valueColorClass="text-blue-400"
          panelClass={tokens.panelBg}
          icon={<ArrowUpRight className="w-5 h-5 text-blue-400" />}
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
          accentClass="border-l-orange-500"
          valueColorClass="text-orange-400"
          panelClass={tokens.panelBg}
          badgeText="NO STOCK IMPACT"
          badgeClass="bg-orange-500/20 text-orange-300 border-orange-400/40"
          icon={<Flame className="w-5 h-5 text-orange-400" />}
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
          accentClass="border-l-cyan-400"
          valueColorClass="text-cyan-300"
          panelClass={tokens.panelBg}
          badgeText="DEDUPLICATED"
          badgeClass="bg-cyan-500/20 text-cyan-200 border-cyan-400/40"
          icon={<ArrowLeftRight className="w-5 h-5 text-cyan-400" />}
          compact
        />
      </div>

      {/* B, C, D Analytical Panels */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3 2xl:gap-4">
        {/* B. Top Five Floors by Delivery */}
        <div
          className={`${
            showAlerts ? 'lg:col-span-5' : 'lg:col-span-6'
          } rounded-xl ${tokens.panelBg} p-3 lg:p-4 2xl:p-5 flex flex-col min-h-0`}
        >
          <div className="flex items-center justify-between gap-2 mb-2 shrink-0">
            <h3 className="font-extrabold uppercase tracking-wide text-white text-[clamp(13px,1vw,22px)] flex items-center gap-2">
              <Trophy className="w-5 h-5 text-amber-400" />
              <span>TOP 5 FLOORS BY DELIVERY</span>
            </h3>
            <span className="text-[11px] 2xl:text-sm font-bold text-blue-300 uppercase">
              NORMAL NEEDLE
            </span>
          </div>

          <div ref={top5Ref} className="flex-1 min-h-[200px] w-full">
            {top5ChartData.length === 0 ||
            top5ChartData.every((d) => d.Delivered === 0) ? (
              <div className="h-full flex items-center justify-center text-slate-400 text-sm border border-dashed border-slate-700 rounded-lg">
                No Normal needle deliveries recorded for {payload.businessDate}
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={top5ChartData}
                  layout="vertical"
                  margin={{ top: 10, right: 86, left: 10, bottom: 10 }}
                >
                  <defs>
                    <linearGradient id={`ddTop5-${uid}`} x1="0" y1="0" x2="1" y2="0">
                      <stop offset="0%" stopColor="#2563EB" />
                      <stop offset="100%" stopColor="#38BDF8" />
                    </linearGradient>
                  </defs>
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
                    fill={`url(#ddTop5-${uid})`}
                    radius={[0, 8, 8, 0]}
                    maxBarSize={32}
                    isAnimationActive={false}
                  >
                    <LabelList
                      dataKey="Delivered"
                      content={
                        <CollidingDataLabel
                          orientation="horizontal"
                          fill="#F8FAFC"
                          haloColor={tokens.chartHaloColor}
                          fontSize={13}
                          offset={8}
                          leaderColor="#38BDF8"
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
            <div className="grid grid-cols-5 gap-1.5 pt-2 border-t border-slate-700/60 shrink-0">
              {payload.topDeliveryFloors.map((f) => (
                <div
                  key={f.floorId}
                  className={`px-2 py-1.5 rounded-lg ${tokens.panelSubtleBg} text-center`}
                >
                  <span className="block text-[10px] font-black text-amber-300">
                    #{f.rank} {f.floorCode || f.floorName}
                  </span>
                  <span className="font-mono font-bold text-xs text-white">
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
          } rounded-xl ${tokens.panelBg} p-3 lg:p-4 2xl:p-5 flex flex-col min-h-0`}
        >
          <div className="flex items-center justify-between gap-2 mb-2 shrink-0">
            <h3 className="font-extrabold uppercase tracking-wide text-white text-[clamp(13px,1vw,22px)] flex items-center gap-2">
              <Flame className="w-5 h-5 text-orange-400" />
              <span>BNR OVERVIEW</span>
            </h3>
            {(bnr?.idleBnr ?? 0) > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-200 border border-amber-400/40">
                Idle BNR: {formatChartQuantity(bnr?.idleBnr ?? 0)}
              </span>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2 mb-2.5 shrink-0">
            <div className={`rounded-lg ${tokens.panelSubtleBg} border-l-2 border-l-orange-500 p-2.5`}>
              <span className="block text-[10px] uppercase font-bold text-slate-400">
                TOTAL NORMAL BNR
              </span>
              <span className="font-mono font-black text-orange-400 text-[clamp(18px,1.4vw,30px)]">
                {formatChartQuantity(bnr?.totalNormalBnr ?? 0)}
              </span>
            </div>
            <div className={`rounded-lg ${tokens.panelSubtleBg} border-l-2 border-l-blue-500 p-2.5`}>
              <span className="block text-[10px] uppercase font-bold text-slate-400">
                REGULAR BNR
              </span>
              <span className="font-mono font-black text-blue-300 text-[clamp(18px,1.4vw,30px)]">
                {formatChartQuantity(bnr?.runningBnr ?? 0)}
              </span>
            </div>
            <div className={`rounded-lg ${tokens.panelSubtleBg} border-l-2 border-l-purple-500 p-2.5`}>
              <span className="block text-[10px] uppercase font-bold text-slate-400">
                NEW BNR
              </span>
              <span className="font-mono font-black text-purple-300 text-[clamp(18px,1.4vw,30px)]">
                {formatChartQuantity(bnr?.newBnr ?? 0)}
              </span>
            </div>
          </div>

          <div ref={bnrRef} className="flex-1 min-h-[160px] w-full">
            {bnrChartData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-slate-400 text-sm border border-dashed border-slate-700 rounded-lg">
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
                    radius={[5, 5, 0, 0]}
                    maxBarSize={26}
                    isAnimationActive={false}
                  >
                    <LabelList
                      dataKey="Regular"
                      content={
                        <CollidingDataLabel
                          orientation="vertical"
                          fill="#FDBA74"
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
                    fill="#A855F7"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={26}
                    isAnimationActive={false}
                  >
                    <LabelList
                      dataKey="New"
                      content={
                        <CollidingDataLabel
                          orientation="vertical"
                          fill="#D8B4FE"
                          haloColor={tokens.chartHaloColor}
                          fontSize={11}
                          offset={6}
                          leaderColor="#A855F7"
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
            className={`lg:col-span-3 rounded-xl ${tokens.panelBg} border-t-4 border-t-rose-500 p-3 lg:p-4 2xl:p-5 flex flex-col gap-2.5 min-h-0`}
          >
            <div className="flex items-center justify-between gap-2 shrink-0">
              <h3 className="font-extrabold uppercase tracking-wide text-rose-200 text-[clamp(13px,1vw,22px)] flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-rose-400" />
                <span>STOCK ALERTS</span>
              </h3>
              {(idleKpis?.todayDelivery ?? 0) > 0 && (
                <span className="text-[10px] font-bold text-amber-300">
                  Idle Active
                </span>
              )}
            </div>

            {/* Zero Stock Items */}
            <div className="rounded-lg bg-rose-950/45 border border-rose-500/40 p-3 flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[clamp(11px,0.8vw,16px)] font-extrabold uppercase text-rose-200 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-rose-400" />
                  <span>Zero Stock Items</span>
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-200">
                  Idle: {formatChartQuantity(alerts?.zeroStockIdleCount ?? 0)}
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="font-mono font-black text-rose-400 text-[clamp(24px,1.9vw,40px)] leading-tight">
                  {formatChartQuantity(alerts?.zeroStockNormalCount ?? 0)}
                </span>
                <span className="text-xs text-slate-300 font-semibold">
                  / {formatChartQuantity(alerts?.totalAssignedNormalPairs ?? 0)} Normal floor-items
                </span>
              </div>
              {alerts && alerts.topZeroStockFloors.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {alerts.topZeroStockFloors.slice(0, 4).map((f) => (
                    <span
                      key={f.floorId}
                      className="px-1.5 py-0.5 rounded bg-black/35 text-[10px] font-mono text-rose-200 border border-rose-500/30"
                    >
                      {f.floorCode || f.floorName}: {f.normalZeroCount}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Low Stock Items (Honest Unconfigured Threshold State) */}
            <div className="rounded-lg bg-slate-900/75 border border-slate-600/60 p-3 flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[clamp(11px,0.8vw,16px)] font-extrabold uppercase text-slate-200 flex items-center gap-1.5">
                  <Info className="w-4 h-4 text-sky-400" />
                  <span>Low Stock Items</span>
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-700 text-slate-300">
                  UNCONFIGURED
                </span>
              </div>
              <span className="font-bold italic text-amber-300 text-[clamp(14px,1vw,22px)]">
                {alerts?.lowStockStatusLabel || 'Threshold Not Configured'}
              </span>
              <span className="text-[11px] text-slate-400">
                No minimum reorder threshold defined in Needle Master catalogs.
              </span>
            </div>

            {/* Non-Moving Items (>= 60 Days) */}
            <div className="rounded-lg bg-amber-950/40 border border-amber-500/40 p-3 flex-1 flex flex-col justify-between gap-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[clamp(11px,0.8vw,16px)] font-extrabold uppercase text-amber-200 flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-amber-400" />
                  <span>Non-Moving (60+ Days)</span>
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-500/20 text-teal-200">
                  Idle: {formatChartQuantity(alerts?.nonMovingIdleCount ?? 0)}
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="font-mono font-black text-amber-300 text-[clamp(24px,1.9vw,40px)] leading-tight">
                  {formatChartQuantity(alerts?.nonMovingNormalCount ?? 0)}
                </span>
                <span className="text-xs text-slate-300 font-semibold">
                  Normal items ({formatChartQuantity(alerts?.nonMovingTotalStockNormal ?? 0)} PCS)
                </span>
              </div>
              <span className="text-[11px] text-amber-200/80">
                Stock &gt; 0 with zero qualifying movement in 60+ days (BNR excluded).
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
