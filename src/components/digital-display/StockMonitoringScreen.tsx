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
import {
  DISPLAY_CATEGORICAL_PALETTE,
  DISPLAY_GRADIENTS,
  getDisplayThemeTokens,
} from './DisplayLayout'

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
    return (normal?.stockDistribution ?? [])
      .filter((d) => d.quantity > 0)
      .map((d) => ({
        ...d,
        displayColor: d.key === 'RUNNING' ? '#2563EB' : '#8B5CF6',
      }))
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
    <div className="h-full w-full px-4 lg:px-6 2xl:px-8 py-3 2xl:py-4 flex flex-col gap-3 2xl:gap-4">
      {/* Screen Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0 rounded-2xl px-4 py-2.5 bg-gradient-to-r from-[#F5F3FF] via-[#EFF6FF] to-white border border-[#DDD6FE] border-l-4 border-l-[#8B5CF6] shadow-[0_2px_10px_rgba(124,58,237,0.06)]">
        <div className="flex items-center gap-2.5">
          <span className="w-2 h-6 rounded-full bg-gradient-to-b from-[#2563EB] to-[#8B5CF6]" />
          <h2 className="font-black uppercase tracking-wider text-[#17243B] text-[clamp(16px,1.3vw,30px)]">
            NEEDLE STOCK &amp; INVENTORY MONITORING
          </h2>
        </div>
        <span className="px-3 py-1 rounded-full bg-white border border-[#E2E8F0] text-[clamp(11px,0.78vw,16px)] font-bold text-[#334155] font-mono">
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
          accentClass="border-l-[#2563EB]"
          valueColorClass="text-[#1D4ED8]"
          panelClass={tokens.cardClass}
          badgeText="NORMAL"
          badgeClass="bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]"
          iconWrapperClass="bg-[#EFF6FF] border border-[#BFDBFE]"
          icon={<Layers className="w-5 h-5 text-[#2563EB]" />}
          compact
        />

        <DisplayKPICard
          label="NEW STOCK"
          value={formatChartQuantity(normal?.kpis.newStock ?? 0)}
          unit="PCS"
          subtitle="Normal — New Needle"
          accentClass="border-l-[#8B5CF6]"
          valueColorClass="text-[#6D28D9]"
          panelClass={tokens.cardClass}
          badgeText="NORMAL"
          badgeClass="bg-[#F5F3FF] text-[#6D28D9] border-[#DDD6FE]"
          iconWrapperClass="bg-[#F5F3FF] border border-[#DDD6FE]"
          icon={<Layers className="w-5 h-5 text-[#8B5CF6]" />}
          compact
        />

        <DisplayKPICard
          label="TOTAL NORMAL STOCK"
          value={formatChartQuantity(totalNormal)}
          unit="PCS"
          subtitle="Combined Regular + New"
          gradientBackground={DISPLAY_GRADIENTS.blueToPurple}
          isDarkGradient
          badgeText="NORMAL TOTAL"
          iconWrapperClass="bg-white/20 border border-white/25"
          icon={<Boxes className="w-5 h-5 text-white" />}
          compact
        />

        <DisplayKPICard
          label="IDLE STOCK"
          value={formatChartQuantity(idle?.kpis.totalIdleStock ?? 0)}
          unit="PCS"
          subtitle={`Separate Inventory • Active Floors: ${
            idle?.kpis.activeIdleFloorsCount ?? 0
          } / ${idle?.kpis.totalAuthorizedFloorsCount ?? 0}`}
          gradientBackground={DISPLAY_GRADIENTS.emeraldToTeal}
          isDarkGradient
          badgeText="IDLE ONLY"
          iconWrapperClass="bg-white/20 border border-white/25"
          icon={<Clock className="w-5 h-5 text-white" />}
          compact
        />
      </div>

      {/* Main 2x2 Analytical Grid */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 grid-rows-2 gap-3 2xl:gap-4">
        {/* B. Floor-wise Normal Stock Horizontal Bars */}
        <div
          className={`lg:col-span-7 ${tokens.cardClass} p-3 lg:p-4 flex flex-col min-h-0`}
        >
          <div className="flex items-center justify-between gap-2 mb-1.5 shrink-0">
            <h3 className="font-extrabold uppercase tracking-wide text-[#17243B] text-[clamp(13px,1vw,22px)] flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-[#2563EB]">
                <Boxes className="w-4 h-4" />
              </span>
              <span>FLOOR-WISE NORMAL NEEDLE STOCK</span>
            </h3>
            <span className="px-2.5 py-0.5 rounded-full bg-[#ECFEFF] border border-[#A5F3FC] text-[clamp(10px,0.75vw,15px)] font-mono font-extrabold text-[#0E7490]">
              Total: {formatChartQuantity(totalNormal)} PCS
            </span>
          </div>

          <div ref={floorBarRef} className="flex-1 min-h-[150px] w-full">
            {floorStockData.length === 0 ? (
              <div className="h-full flex items-center justify-center rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] text-[#475569] text-sm font-semibold">
                No positive Normal floor stock recorded
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={floorStockData}
                  layout="vertical"
                  margin={{ top: 4, right: 78, left: 6, bottom: 4 }}
                >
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
                    radius={[0, 7, 7, 0]}
                    maxBarSize={20}
                    isAnimationActive={false}
                  >
                    {floorStockData.map((entry, idx) => (
                      <Cell
                        key={entry.name}
                        fill={DISPLAY_CATEGORICAL_PALETTE[idx % DISPLAY_CATEGORICAL_PALETTE.length]}
                      />
                    ))}
                    <LabelList
                      dataKey="Stock"
                      content={
                        <CollidingDataLabel
                          orientation="horizontal"
                          fill="#17243B"
                          haloColor={tokens.chartHaloColor}
                          fontSize={12}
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
        </div>

        {/* C. Normal Stock Distribution (Regular vs New Donut) */}
        <div
          className={`lg:col-span-5 ${tokens.cardClass} p-3 lg:p-4 flex flex-col min-h-0`}
        >
          <div className="flex items-center justify-between gap-2 mb-1.5 shrink-0">
            <h3 className="font-extrabold uppercase tracking-wide text-[#17243B] text-[clamp(13px,1vw,22px)] flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-[#F5F3FF] border border-[#DDD6FE] text-[#8B5CF6]">
                <PieIcon className="w-4 h-4" />
              </span>
              <span>NORMAL STOCK DISTRIBUTION</span>
            </h3>
            <span className="px-2.5 py-0.5 rounded-full bg-[#F5F3FF] border border-[#DDD6FE] text-[11px] 2xl:text-xs font-extrabold text-[#6D28D9] uppercase">
              REGULAR VS NEW
            </span>
          </div>

          <div className="flex-1 min-h-0 grid grid-cols-12 gap-3 items-center">
            <div className="col-span-6 h-full min-h-[150px] relative">
              {normalDistData.length === 0 ? (
                <div className="h-full flex items-center justify-center rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] text-[#475569] text-xs font-semibold">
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
                        stroke="#FFFFFF"
                        strokeWidth={3}
                        isAnimationActive={false}
                      >
                        {normalDistData.map((entry) => (
                          <Cell key={entry.key} fill={entry.displayColor} />
                        ))}
                      </Pie>
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="text-[10px] 2xl:text-xs font-bold uppercase text-[#64748B]">
                      TOTAL NORMAL
                    </span>
                    <span className="font-black font-mono text-[#17243B] text-[clamp(18px,1.5vw,32px)] leading-tight">
                      {formatChartQuantity(totalNormal)}
                    </span>
                    <span className="text-[10px] 2xl:text-xs font-bold text-[#64748B]">
                      PCS
                    </span>
                  </div>
                </>
              )}
            </div>

            <div className="col-span-6 space-y-2.5">
              {normalDistData.map((slice) => {
                const isRegular = slice.key === 'RUNNING'
                return (
                  <div
                    key={slice.key}
                    className={`p-3 rounded-xl border flex flex-col gap-1 ${
                      isRegular
                        ? 'bg-[#EFF6FF] border-[#BFDBFE]'
                        : 'bg-[#F5F3FF] border-[#DDD6FE]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 font-bold text-[clamp(12px,0.85vw,18px)] text-[#17243B]">
                        <span
                          className="w-3 h-3 rounded-full shrink-0"
                          style={{ backgroundColor: slice.displayColor }}
                        />
                        <span>{isRegular ? 'REGULAR' : 'NEW'}</span>
                      </span>
                      <span
                        className={`font-mono font-extrabold text-[clamp(12px,0.85vw,18px)] ${
                          isRegular ? 'text-[#1D4ED8]' : 'text-[#6D28D9]'
                        }`}
                      >
                        {slice.percentage}%
                      </span>
                    </div>
                    <div className="font-mono font-black text-[#17243B] text-[clamp(18px,1.4vw,30px)]">
                      {formatChartQuantity(slice.quantity)}{' '}
                      <span className="text-xs font-bold text-[#475569]">PCS</span>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>

        {/* D. Monthly Closing Stock Trend (Last 6 Months — Regular & New) */}
        <div
          className={`lg:col-span-7 ${tokens.cardClass} p-3 lg:p-4 flex flex-col min-h-0`}
        >
          <div className="flex items-center justify-between gap-2 mb-1.5 shrink-0">
            <h3 className="font-extrabold uppercase tracking-wide text-[#17243B] text-[clamp(13px,1vw,22px)] flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-[#ECFEFF] border border-[#A5F3FC] text-[#0891B2]">
                <TrendingUp className="w-4 h-4" />
              </span>
              <span>6-MONTH NORMAL CLOSING STOCK TREND</span>
            </h3>
            <div className="flex items-center gap-2 text-[clamp(11px,0.75vw,15px)] font-extrabold">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#EFF6FF] border border-[#BFDBFE] text-[#1D4ED8]">
                <span className="w-2.5 h-2.5 rounded-full bg-[#2563EB]" />
                <span>Regular</span>
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#F5F3FF] border border-[#DDD6FE] text-[#6D28D9]">
                <span className="w-2.5 h-2.5 rounded-full bg-[#8B5CF6]" />
                <span>New</span>
              </span>
            </div>
          </div>

          <div ref={trendChartRef} className="flex-1 min-h-[150px] w-full">
            {!hasTrendData ? (
              <div className="h-full flex items-center justify-center rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] text-[#475569] text-sm font-semibold">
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
                      <stop offset="5%" stopColor="#2563EB" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#2563EB" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id={`ddNewArea-${uid}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#8B5CF6" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#8B5CF6" stopOpacity={0.02} />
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
                    stroke="#2563EB"
                    strokeWidth={3}
                    fill={`url(#ddRegArea-${uid})`}
                    dot={{ r: 4, fill: '#2563EB', stroke: '#ffffff', strokeWidth: 2 }}
                    isAnimationActive={false}
                  >
                    <LabelList
                      dataKey="Regular"
                      content={
                        <CollidingDataLabel
                          orientation="vertical"
                          fill="#1D4ED8"
                          haloColor={tokens.chartHaloColor}
                          fontSize={11}
                          offset={9}
                          leaderColor="#2563EB"
                        />
                      }
                    />
                  </Area>
                  <Area
                    type="monotone"
                    dataKey="New"
                    stroke="#8B5CF6"
                    strokeWidth={3}
                    fill={`url(#ddNewArea-${uid})`}
                    dot={{ r: 4, fill: '#8B5CF6', stroke: '#ffffff', strokeWidth: 2 }}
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
                          offset={9}
                          leaderColor="#8B5CF6"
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
        <div
          className={`lg:col-span-5 ${tokens.pastelTealCardClass} border-l-4 border-l-[#14B8A6] p-3 lg:p-4 flex flex-col min-h-0`}
        >
          <div className="flex items-center justify-between gap-2 mb-2 shrink-0">
            <div className="flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-white border border-[#99F6E4] text-[#0F766E]">
                <Clock className="w-4 h-4" />
              </span>
              <h3 className="font-extrabold uppercase tracking-wide text-[#0F766E] text-[clamp(13px,1vw,22px)]">
                IDLE NEEDLE STOCK BY FLOOR
              </h3>
            </div>
            <span className="px-2.5 py-0.5 rounded-full text-[10px] 2xl:text-xs font-extrabold uppercase bg-white text-[#0F766E] border border-[#99F6E4]">
              SEPARATE IDLE METRIC
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 mb-2.5 shrink-0">
            <div className="rounded-xl bg-white border border-[#99F6E4] px-2.5 py-1.5 shadow-2xs">
              <span className="block text-[10px] uppercase font-bold text-[#64748B]">
                Today Recv
              </span>
              <span className="font-mono font-black text-[#0F766E] text-[clamp(14px,1.05vw,22px)]">
                {formatChartQuantity(idle?.kpis.todayReceived ?? 0)}
              </span>
            </div>
            <div className="rounded-xl bg-white border border-[#FED7AA] px-2.5 py-1.5 shadow-2xs">
              <span className="block text-[10px] uppercase font-bold text-[#64748B]">
                Today Delv
              </span>
              <span className="font-mono font-black text-[#C2410C] text-[clamp(14px,1.05vw,22px)]">
                {formatChartQuantity(idle?.kpis.todayDelivery ?? 0)}
              </span>
            </div>
            <div className="rounded-xl bg-white border border-[#A7F3D0] px-2.5 py-1.5 shadow-2xs">
              <span className="block text-[10px] uppercase font-bold text-[#64748B]">
                Month Delv
              </span>
              <span className="font-mono font-black text-[#047857] text-[clamp(14px,1.05vw,22px)]">
                {formatChartQuantity(idle?.kpis.monthlyDelivery ?? 0)}
              </span>
            </div>
          </div>

          <div className="flex-1 min-h-0 flex flex-col justify-center space-y-2 overflow-hidden">
            {idleTopFloors.length === 0 ? (
              <div className="text-center text-[#0F766E] text-xs font-semibold py-6 border border-dashed border-[#99F6E4] rounded-xl bg-white/80">
                Zero Idle Needle stock across authorized floors
              </div>
            ) : (
              idleTopFloors.map((fl) => (
                <div key={fl.floorId} className="space-y-1">
                  <div className="flex items-center justify-between text-[clamp(11px,0.8vw,16px)] font-bold">
                    <span className="text-[#17243B] truncate">
                      {fl.floorCode ? `${fl.floorCode} — ${fl.floorName}` : fl.floorName}
                    </span>
                    <span className="font-mono font-extrabold text-[#0F766E] shrink-0">
                      {formatChartQuantity(fl.stock)} PCS
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-[#CCFBF1] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#14B8A6] to-[#F59E0B]"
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
