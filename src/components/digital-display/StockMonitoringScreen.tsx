'use client'

import * as React from 'react'
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  LabelList,
} from 'recharts'
import { Layers, Boxes, Clock, PieChart as PieIcon, TrendingUp } from 'lucide-react'
import { formatChartAxisTick, formatChartQuantity } from '@/components/dashboard/chart-formatters'
import {
  CollidingDataLabel,
  useChartLabelCollision,
} from '@/components/dashboard/chart-label-collision'
import type { DigitalDisplayDataPayload } from '@/lib/digital-display/display-types'
import { DisplayKPICard } from './DisplayKPICard'
import { getDisplayThemeTokens } from './DisplayLayout'

interface StockMonitoringScreenProps {
  payload: DigitalDisplayDataPayload
  isActive: boolean
}

export function StockMonitoringScreen({
  payload,
  isActive,
}: StockMonitoringScreenProps) {
  const tokens = getDisplayThemeTokens(payload.settings.theme)
  const floorBarRef = React.useRef<HTMLDivElement>(null)
  const trendChartRef = React.useRef<HTMLDivElement>(null)
  const uid = React.useId().replace(/:/g, '')

  const dashboard = payload.dashboard
  const normal = dashboard?.normal
  const idle = dashboard?.idle

  const floorStockData = React.useMemo(() => {
    const items = normal?.floorStock.combined.items ?? []
    return [...items]
      .filter((i) => i.stock > 0)
      .sort((a, b) => b.stock - a.stock)
      .slice(0, 12)
      .map((i) => ({
        name: i.floorCode || i.floorName,
        fullName: i.floorName,
        Stock: i.stock,
      }))
  }, [normal])

  const normalDistData = React.useMemo(() => {
    return (normal?.stockDistribution ?? []).filter((d) => d.quantity > 0)
  }, [normal])

  const sixMonthTrend = React.useMemo(() => {
    return (dashboard?.monthlyStockTrend ?? []).slice(-6).map((pt) => ({
      name: pt.monthLabel,
      Regular: pt.runningStock,
      New: pt.newStock,
    }))
  }, [dashboard])

  const idleTopFloors = React.useMemo(() => {
    const items = idle?.floorStock.items ?? []
    const positive = items.filter((i) => i.stock > 0).sort((a, b) => b.stock - a.stock)
    const maxVal = positive[0]?.stock || 1
    return positive.slice(0, 6).map((i) => ({
      ...i,
      pctOfMax: Math.max(6, Math.round((i.stock / maxVal) * 100)),
    }))
  }, [idle])

  useChartLabelCollision(floorBarRef, [floorStockData, isActive, payload.settings.theme])
  useChartLabelCollision(trendChartRef, [sixMonthTrend, isActive, payload.settings.theme])

  const totalNormal = normal?.kpis.totalNormalStock ?? 0
  const hasTrendData = sixMonthTrend.some((p) => p.Regular > 0 || p.New > 0)

  return (
    <div className="h-full w-full px-4 lg:px-6 2xl:px-8 py-3 2xl:py-5 flex flex-col gap-3 2xl:gap-4">
      {/* Screen Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5">
          <span className="w-2 h-7 rounded-full bg-blue-500" />
          <h2 className="font-black uppercase tracking-wider text-white text-[clamp(16px,1.35vw,32px)]">
            NEEDLE STOCK &amp; INVENTORY MONITORING
          </h2>
        </div>
        <span className="text-[clamp(11px,0.8vw,17px)] font-semibold text-slate-300 font-mono">
          Closing Balances as of {payload.businessDate}
        </span>
      </div>

      {/* A. Stock KPI Cards (Normal Separated from Idle) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 2xl:gap-4 shrink-0">
        <DisplayKPICard
          label="REGULAR STOCK"
          value={formatChartQuantity(normal?.kpis.runningStock ?? 0)}
          unit="PCS"
          subtitle="Normal — Regular Needle"
          accentClass="border-l-blue-600"
          valueColorClass="text-blue-400"
          panelClass={tokens.panelBg}
          badgeText="NORMAL"
          badgeClass="bg-blue-600/25 text-blue-300 border-blue-500/40"
          icon={<Layers className="w-5 h-5 text-blue-400" />}
          compact
        />

        <DisplayKPICard
          label="NEW STOCK"
          value={formatChartQuantity(normal?.kpis.newStock ?? 0)}
          unit="PCS"
          subtitle="Normal — New Needle"
          accentClass="border-l-purple-500"
          valueColorClass="text-purple-400"
          panelClass={tokens.panelBg}
          badgeText="NORMAL"
          badgeClass="bg-purple-600/25 text-purple-300 border-purple-500/40"
          icon={<Layers className="w-5 h-5 text-purple-400" />}
          compact
        />

        <DisplayKPICard
          label="TOTAL NORMAL STOCK"
          value={formatChartQuantity(totalNormal)}
          unit="PCS"
          subtitle="Combined Regular + New"
          accentClass="border-l-indigo-500"
          valueColorClass="text-indigo-300"
          panelClass={tokens.panelBg}
          badgeText="NORMAL TOTAL"
          badgeClass="bg-indigo-600/25 text-indigo-300 border-indigo-400/40"
          icon={<Boxes className="w-5 h-5 text-indigo-300" />}
          compact
        />

        <DisplayKPICard
          label="IDLE STOCK"
          value={formatChartQuantity(idle?.kpis.totalIdleStock ?? 0)}
          unit="PCS"
          subtitle={`Separate Inventory • Active Floors: ${
            idle?.kpis.activeIdleFloorsCount ?? 0
          } / ${idle?.kpis.totalAuthorizedFloorsCount ?? 0}`}
          accentClass="border-l-amber-500"
          valueColorClass="text-amber-300"
          panelClass="bg-gradient-to-br from-[#1f1b10]/95 to-[#122624]/95 border border-amber-500/45 shadow-2xl"
          badgeText="IDLE ONLY"
          badgeClass="bg-amber-500/25 text-amber-200 border-amber-400/50"
          icon={<Clock className="w-5 h-5 text-amber-300" />}
          compact
        />
      </div>

      {/* Main 2x2 Analytical Grid */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 grid-rows-2 gap-3 2xl:gap-4">
        {/* B. Floor-wise Normal Stock Horizontal Bars */}
        <div
          className={`lg:col-span-7 rounded-xl ${tokens.panelBg} p-3 lg:p-4 flex flex-col min-h-0`}
        >
          <div className="flex items-center justify-between gap-2 mb-1.5 shrink-0">
            <h3 className="font-extrabold uppercase tracking-wide text-white text-[clamp(13px,1vw,22px)] flex items-center gap-2">
              <Boxes className="w-4 h-4 text-blue-400" />
              <span>FLOOR-WISE NORMAL NEEDLE STOCK</span>
            </h3>
            <span className="text-[clamp(10px,0.75vw,15px)] font-mono font-bold text-cyan-300">
              Total: {formatChartQuantity(totalNormal)} PCS
            </span>
          </div>

          <div ref={floorBarRef} className="flex-1 min-h-[150px] w-full">
            {floorStockData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-slate-400 text-sm">
                No positive Normal floor stock recorded
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={floorStockData}
                  layout="vertical"
                  margin={{ top: 4, right: 78, left: 6, bottom: 4 }}
                >
                  <defs>
                    <linearGradient id={`ddFloorStock-${uid}`} x1="0" y1="0" x2="1" y2="0">
                      <stop offset="0%" stopColor="#2563EB" />
                      <stop offset="100%" stopColor="#06B6D4" />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    horizontal={false}
                    stroke={tokens.gridLine}
                  />
                  <XAxis
                    type="number"
                    tick={{ fill: tokens.axisTick, fontSize: 11, fontWeight: 600 }}
                    tickFormatter={formatChartAxisTick}
                    axisLine={{ stroke: tokens.gridLine }}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={76}
                    tick={{ fill: tokens.axisTick, fontSize: 12, fontWeight: 700 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Bar
                    dataKey="Stock"
                    fill={`url(#ddFloorStock-${uid})`}
                    radius={[0, 6, 6, 0]}
                    maxBarSize={20}
                    isAnimationActive={false}
                  >
                    <LabelList
                      dataKey="Stock"
                      content={
                        <CollidingDataLabel
                          orientation="horizontal"
                          fill="#F8FAFC"
                          haloColor={tokens.chartHaloColor}
                          fontSize={12}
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
        </div>

        {/* C. Normal Stock Distribution (Regular vs New Donut) */}
        <div
          className={`lg:col-span-5 rounded-xl ${tokens.panelBg} p-3 lg:p-4 flex flex-col min-h-0`}
        >
          <div className="flex items-center justify-between gap-2 mb-1.5 shrink-0">
            <h3 className="font-extrabold uppercase tracking-wide text-white text-[clamp(13px,1vw,22px)] flex items-center gap-2">
              <PieIcon className="w-4 h-4 text-purple-400" />
              <span>NORMAL STOCK DISTRIBUTION</span>
            </h3>
            <span className="text-[11px] 2xl:text-sm font-bold text-slate-400 uppercase">
              REGULAR VS NEW
            </span>
          </div>

          <div className="flex-1 min-h-0 grid grid-cols-12 gap-3 items-center">
            <div className="col-span-6 h-full min-h-[150px] relative">
              {normalDistData.length === 0 ? (
                <div className="h-full flex items-center justify-center text-slate-400 text-xs">
                  No Normal stock data
                </div>
              ) : (
                <>
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={normalDistData}
                        dataKey="quantity"
                        nameKey="label"
                        innerRadius="58%"
                        outerRadius="86%"
                        paddingAngle={3}
                        stroke="#0b152a"
                        strokeWidth={2}
                        isAnimationActive={false}
                      >
                        {normalDistData.map((entry) => (
                          <Cell key={entry.key} fill={entry.color} />
                        ))}
                      </Pie>
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="text-[10px] 2xl:text-xs font-bold uppercase text-slate-400">
                      TOTAL NORMAL
                    </span>
                    <span className="font-black font-mono text-white text-[clamp(18px,1.5vw,32px)] leading-tight">
                      {formatChartQuantity(totalNormal)}
                    </span>
                    <span className="text-[10px] 2xl:text-xs font-bold text-slate-400">
                      PCS
                    </span>
                  </div>
                </>
              )}
            </div>

            <div className="col-span-6 space-y-2.5">
              {normalDistData.map((slice) => (
                <div
                  key={slice.key}
                  className={`p-3 rounded-lg ${tokens.panelSubtleBg} flex flex-col gap-1`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 font-bold text-[clamp(12px,0.85vw,18px)] text-white">
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: slice.color }}
                      />
                      <span>{slice.key === 'RUNNING' ? 'REGULAR' : 'NEW'}</span>
                    </span>
                    <span className="font-mono font-extrabold text-cyan-300 text-[clamp(12px,0.85vw,18px)]">
                      {slice.percentage}%
                    </span>
                  </div>
                  <div className="font-mono font-black text-white text-[clamp(18px,1.4vw,30px)]">
                    {formatChartQuantity(slice.quantity)}{' '}
                    <span className="text-xs font-bold text-slate-400">PCS</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* D. Monthly Closing Stock Trend (Last 6 Months — Regular & New) */}
        <div
          className={`lg:col-span-7 rounded-xl ${tokens.panelBg} p-3 lg:p-4 flex flex-col min-h-0`}
        >
          <div className="flex items-center justify-between gap-2 mb-1.5 shrink-0">
            <h3 className="font-extrabold uppercase tracking-wide text-white text-[clamp(13px,1vw,22px)] flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-cyan-400" />
              <span>6-MONTH NORMAL CLOSING STOCK TREND</span>
            </h3>
            <div className="flex items-center gap-4 text-[clamp(11px,0.75vw,15px)] font-bold">
              <span className="inline-flex items-center gap-1.5 text-blue-300">
                <span className="w-3 h-3 rounded-full bg-[#3B82F6]" />
                <span>Regular</span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-purple-300">
                <span className="w-3 h-3 rounded-full bg-[#A855F7]" />
                <span>New</span>
              </span>
            </div>
          </div>

          <div ref={trendChartRef} className="flex-1 min-h-[150px] w-full">
            {!hasTrendData ? (
              <div className="h-full flex items-center justify-center text-slate-400 text-sm">
                No historical monthly closing stock available
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={sixMonthTrend}
                  margin={{ top: 30, right: 24, left: 6, bottom: 8 }}
                >
                  <defs>
                    <linearGradient id={`ddRegArea-${uid}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#3B82F6" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id={`ddNewArea-${uid}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#A855F7" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#A855F7" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={tokens.gridLine} />
                  <XAxis
                    dataKey="name"
                    tick={{ fill: tokens.axisTick, fontSize: 12, fontWeight: 700 }}
                    axisLine={{ stroke: tokens.gridLine }}
                    tickLine={false}
                  />
                  <YAxis
                    width={64}
                    tick={{ fill: tokens.axisTick, fontSize: 11, fontWeight: 600 }}
                    tickFormatter={formatChartAxisTick}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Area
                    type="monotone"
                    dataKey="Regular"
                    stroke="#3B82F6"
                    strokeWidth={3}
                    fill={`url(#ddRegArea-${uid})`}
                    dot={{ r: 4, fill: '#3B82F6', stroke: '#ffffff', strokeWidth: 2 }}
                    isAnimationActive={false}
                  >
                    <LabelList
                      dataKey="Regular"
                      content={
                        <CollidingDataLabel
                          orientation="vertical"
                          fill="#93C5FD"
                          haloColor={tokens.chartHaloColor}
                          fontSize={11}
                          offset={9}
                          leaderColor="#3B82F6"
                        />
                      }
                    />
                  </Area>
                  <Area
                    type="monotone"
                    dataKey="New"
                    stroke="#A855F7"
                    strokeWidth={3}
                    fill={`url(#ddNewArea-${uid})`}
                    dot={{ r: 4, fill: '#A855F7', stroke: '#ffffff', strokeWidth: 2 }}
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
                          offset={9}
                          leaderColor="#A855F7"
                        />
                      }
                    />
                  </Area>
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* E. Separate Idle Stock Panel */}
        <div className="lg:col-span-5 rounded-xl bg-gradient-to-br from-[#1d180e]/95 via-[#172026]/95 to-[#0f2422]/95 border border-amber-500/45 p-3 lg:p-4 flex flex-col min-h-0 shadow-2xl">
          <div className="flex items-center justify-between gap-2 mb-2 shrink-0">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-400" />
              <h3 className="font-extrabold uppercase tracking-wide text-amber-200 text-[clamp(13px,1vw,22px)]">
                IDLE NEEDLE STOCK BY FLOOR
              </h3>
            </div>
            <span className="px-2 py-0.5 rounded-full text-[10px] 2xl:text-xs font-extrabold uppercase bg-amber-500/20 text-amber-200 border border-amber-400/40">
              SEPARATE IDLE METRIC
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 mb-2.5 shrink-0">
            <div className="rounded-lg bg-black/30 border border-amber-500/25 px-2.5 py-1.5">
              <span className="block text-[10px] uppercase font-bold text-amber-300/80">
                Today Recv
              </span>
              <span className="font-mono font-black text-teal-300 text-[clamp(14px,1.05vw,22px)]">
                {formatChartQuantity(idle?.kpis.todayReceived ?? 0)}
              </span>
            </div>
            <div className="rounded-lg bg-black/30 border border-amber-500/25 px-2.5 py-1.5">
              <span className="block text-[10px] uppercase font-bold text-amber-300/80">
                Today Delv
              </span>
              <span className="font-mono font-black text-orange-300 text-[clamp(14px,1.05vw,22px)]">
                {formatChartQuantity(idle?.kpis.todayDelivery ?? 0)}
              </span>
            </div>
            <div className="rounded-lg bg-black/30 border border-amber-500/25 px-2.5 py-1.5">
              <span className="block text-[10px] uppercase font-bold text-amber-300/80">
                Month Delv
              </span>
              <span className="font-mono font-black text-amber-200 text-[clamp(14px,1.05vw,22px)]">
                {formatChartQuantity(idle?.kpis.monthlyDelivery ?? 0)}
              </span>
            </div>
          </div>

          <div className="flex-1 min-h-0 flex flex-col justify-center space-y-2 overflow-hidden">
            {idleTopFloors.length === 0 ? (
              <div className="text-center text-amber-200/70 text-xs font-semibold py-6 border border-dashed border-amber-500/30 rounded-lg">
                Zero Idle Needle stock across authorized floors
              </div>
            ) : (
              idleTopFloors.map((fl) => (
                <div key={fl.floorId} className="space-y-1">
                  <div className="flex items-center justify-between text-[clamp(11px,0.8vw,16px)] font-bold">
                    <span className="text-amber-100 truncate">
                      {fl.floorCode ? `${fl.floorCode} — ${fl.floorName}` : fl.floorName}
                    </span>
                    <span className="font-mono text-teal-300 shrink-0">
                      {formatChartQuantity(fl.stock)} PCS
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-slate-900/80 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-amber-500 to-teal-400"
                      style={{ width: `${fl.pctOfMax}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
