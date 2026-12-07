'use client'

import * as React from 'react'
import { Crown, Shield, Users, Building2, AlertCircle } from 'lucide-react'
import type {
  DigitalDisplayDataPayload,
  DigitalDisplayEmployeeProfile,
  DigitalDisplayOrganogramNode,
} from '@/lib/digital-display/display-types'
import { getDisplayThemeTokens } from './DisplayLayout'

interface LeadershipOrganogramScreenProps {
  payload: DigitalDisplayDataPayload
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'M'
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase()
  return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase()
}

function TVPortrait({
  employee,
  sizeClass,
  ringClass,
}: {
  employee: DigitalDisplayEmployeeProfile
  sizeClass: string
  ringClass: string
}) {
  const [hasError, setHasError] = React.useState(false)

  React.useEffect(() => {
    setHasError(false)
  }, [employee.avatar_url])

  const showImg = Boolean(employee.avatar_url) && !hasError

  return (
    <div
      className={`relative ${sizeClass} aspect-[35/45] rounded-lg overflow-hidden border-2 ${ringClass} bg-slate-900 shrink-0 shadow-lg`}
    >
      {showImg ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={employee.avatar_url!}
          alt={employee.name}
          onError={() => setHasError(true)}
          className="w-full h-full object-cover object-top select-none"
          draggable={false}
        />
      ) : (
        <div className="w-full h-full bg-gradient-to-br from-blue-800 via-indigo-900 to-slate-900 flex items-center justify-center text-white font-black text-xl">
          {getInitials(employee.name)}
        </div>
      )}
    </div>
  )
}

function LeadershipSpotlightCard({
  employee,
  tierLabel,
  variant,
}: {
  employee: DigitalDisplayEmployeeProfile
  tierLabel: string
  variant: 'department-head' | 'section-head'
}) {
  const isDept = variant === 'department-head'

  return (
    <div
      className={`rounded-xl px-4 py-3 2xl:px-6 2xl:py-4 flex items-center gap-4 border-2 shadow-2xl ${
        isDept
          ? 'bg-gradient-to-r from-[#1a1608]/95 via-[#0f1f44]/95 to-[#0b1630]/95 border-amber-400/70'
          : 'bg-gradient-to-r from-[#0c1d42]/95 via-[#112554]/95 to-[#0b1630]/95 border-blue-400/60'
      }`}
    >
      <TVPortrait
        employee={employee}
        sizeClass="w-[68px] h-[88px] 2xl:w-[96px] 2xl:h-[124px]"
        ringClass={isDept ? 'border-amber-400' : 'border-blue-400'}
      />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[clamp(10px,0.75vw,15px)] font-black uppercase tracking-wider bg-black/35 border border-white/15">
          {isDept ? (
            <Crown className="w-3.5 h-3.5 text-amber-400" />
          ) : (
            <Shield className="w-3.5 h-3.5 text-blue-400" />
          )}
          <span className={isDept ? 'text-amber-300' : 'text-blue-300'}>
            {tierLabel}
          </span>
        </div>

        <h4 className="font-black text-white text-[clamp(18px,1.3vw,28px)] leading-tight truncate">
          {employee.name}
        </h4>

        <p className="text-[clamp(12px,0.9vw,20px)] font-semibold text-slate-300 truncate">
          {employee.designation_name || employee.roleLabel}
        </p>
      </div>
    </div>
  )
}

function TVTreeMemberCard({
  employee,
  level,
  showDesignation,
}: {
  employee: DigitalDisplayEmployeeProfile | null
  level: number
  showDesignation: boolean
}) {
  const accent =
    level === 0
      ? 'border-amber-400/70 bg-gradient-to-br from-[#131d3a] to-[#0b1429]'
      : level === 1
      ? 'border-blue-400/65 bg-gradient-to-br from-[#0f1f45] to-[#0a1530]'
      : 'border-cyan-500/45 bg-slate-900/90'

  if (!employee) {
    return (
      <div
        className={`w-[190px] px-3 py-2 rounded-lg border border-dashed border-slate-600 bg-slate-900/60 text-center text-xs text-slate-400 italic`}
      >
        Vacant Position
      </div>
    )
  }

  return (
    <div
      className={`w-[210px] 2xl:w-[245px] p-2.5 rounded-xl border ${accent} flex items-center gap-2.5 shadow-lg`}
    >
      <TVPortrait
        employee={employee}
        sizeClass="w-[46px] h-[60px] 2xl:w-[56px] 2xl:h-[72px]"
        ringClass={level === 0 ? 'border-amber-400/80' : 'border-blue-400/70'}
      />
      <div className="min-w-0 flex-1">
        <span className="block text-[9.5px] font-extrabold uppercase tracking-wider text-amber-300 truncate">
          {employee.roleLabel}
        </span>
        <p className="font-extrabold text-white text-[13px] 2xl:text-[15px] leading-tight line-clamp-2">
          {employee.name}
        </p>
        {showDesignation && (
          <p className="text-[11px] 2xl:text-[12px] text-slate-300 truncate mt-0.5">
            {employee.designation_name || 'Staff Member'}
          </p>
        )}
      </div>
    </div>
  )
}

function TVHierarchyBranch({
  node,
  showDesignation,
}: {
  node: DigitalDisplayOrganogramNode
  showDesignation: boolean
}) {
  const isGroup = node.employees.length > 1
  const cols = Math.min(6, Math.max(2, node.employees.length))

  return (
    <div className="flex flex-col items-center">
      {isGroup ? (
        <div className="rounded-xl border border-blue-400/40 bg-[#0b1630]/90 overflow-hidden shadow-xl">
          <div className="px-4 py-1.5 bg-gradient-to-r from-blue-900/90 via-indigo-900/90 to-slate-900 flex items-center justify-between gap-4 border-b border-blue-500/30">
            <span className="text-xs font-black uppercase tracking-wider text-white">
              {node.displayLabel}
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300">
              <Users className="w-3 h-3" />
              {node.employees.length}
            </span>
          </div>
          <div
            className="p-2.5 grid gap-2"
            style={{
              gridTemplateColumns: `repeat(${cols}, minmax(195px, auto))`,
            }}
          >
            {node.employees.map((emp) => (
              <TVTreeMemberCard
                key={emp.id}
                employee={emp}
                level={node.level}
                showDesignation={showDesignation}
              />
            ))}
          </div>
        </div>
      ) : (
        <TVTreeMemberCard
          employee={node.employees[0] ?? null}
          level={node.level}
          showDesignation={showDesignation}
        />
      )}

      {node.children.length > 0 && (
        <div className="flex flex-col items-center">
          <div className="w-[2px] h-4 bg-amber-400/70" />
          {node.children.length === 1 ? (
            <TVHierarchyBranch
              node={node.children[0]}
              showDesignation={showDesignation}
            />
          ) : (
            <div className="flex items-start justify-center">
              {node.children.map((child, idx) => {
                const isFirst = idx === 0
                const isLast = idx === node.children.length - 1
                return (
                  <div
                    key={child.roleId}
                    className="relative flex flex-col items-center px-3 pt-4"
                  >
                    {!isFirst && (
                      <div className="absolute top-0 left-0 right-1/2 h-[2px] bg-amber-400/70" />
                    )}
                    {!isLast && (
                      <div className="absolute top-0 left-1/2 right-0 h-[2px] bg-amber-400/70" />
                    )}
                    <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[2px] h-4 bg-amber-400/70" />
                    <TVHierarchyBranch
                      node={child}
                      showDesignation={showDesignation}
                    />
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function LeadershipOrganogramScreen({
  payload,
}: LeadershipOrganogramScreenProps) {
  const tokens = getDisplayThemeTokens(payload.settings.theme)
  const organogram = payload.organogram
  const viewportRef = React.useRef<HTMLDivElement>(null)
  const contentRef = React.useRef<HTMLDivElement>(null)
  const [fitScale, setFitScale] = React.useState(1)

  React.useLayoutEffect(() => {
    const vp = viewportRef.current
    const ct = contentRef.current
    if (!vp || !ct) return

    const updateFit = () => {
      const vw = vp.clientWidth
      const vh = vp.clientHeight
      const cw = ct.scrollWidth
      const ch = ct.scrollHeight
      if (vw > 0 && vh > 0 && cw > 0 && ch > 0) {
        const scale = Math.min(1, (vw - 16) / cw, (vh - 16) / ch)
        setFitScale(Math.max(0.32, Math.round(scale * 1000) / 1000))
      }
    }

    updateFit()
    if (typeof ResizeObserver !== 'undefined') {
      const obs = new ResizeObserver(updateFit)
      obs.observe(vp)
      obs.observe(ct)
      return () => obs.disconnect()
    }
    window.addEventListener('resize', updateFit)
    return () => window.removeEventListener('resize', updateFit)
  }, [organogram])

  return (
    <div className="h-full w-full px-4 lg:px-6 2xl:px-8 py-3 2xl:py-5 flex flex-col gap-3 2xl:gap-4">
      {/* Screen Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5">
          <span className="w-2 h-7 rounded-full bg-amber-400" />
          <h2 className="font-black uppercase tracking-wider text-white text-[clamp(16px,1.35vw,32px)]">
            DEPARTMENT LEADERSHIP &amp; ORGANIZATIONAL STRUCTURE
          </h2>
          {organogram?.general.showDepartment &&
            organogram.general.departmentName && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-500/20 text-blue-200 border border-blue-400/40">
                <Building2 className="w-3.5 h-3.5" />
                {organogram.general.departmentName}
              </span>
            )}
        </div>

        {organogram && (
          <div className="flex items-center gap-3 text-[clamp(11px,0.8vw,17px)] font-bold text-amber-300">
            <span>Roles: {organogram.totalVisibleRoles}</span>
            <span>•</span>
            <span>Active Team: {organogram.totalVisibleEmployees}</span>
          </div>
        )}
      </div>

      {/* Error / Empty Guard */}
      {payload.organogramError || !organogram ? (
        <div
          className={`flex-1 rounded-xl ${tokens.panelBg} flex flex-col items-center justify-center gap-3 text-center p-8`}
        >
          <AlertCircle className="w-10 h-10 text-amber-400" />
          <p className="text-lg font-bold text-white">
            Organogram Currently Unavailable
          </p>
          <p className="text-sm text-slate-400 max-w-md">
            {payload.organogramError ||
              'No Organogram roles have been configured in System Settings yet.'}
          </p>
        </div>
      ) : (
        <>
          {/* A & B: Department Head & Section Head Spotlight Cards */}
          {(organogram.departmentHeads.length > 0 ||
            organogram.sectionHeads.length > 0) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 2xl:gap-4 shrink-0">
              {organogram.departmentHeads.length > 0 ? (
                <LeadershipSpotlightCard
                  employee={organogram.departmentHeads[0]}
                  tierLabel={
                    organogram.departmentHeadLabel ||
                    organogram.departmentHeads[0].roleLabel ||
                    'DEPARTMENT HEAD'
                  }
                  variant="department-head"
                />
              ) : (
                <div
                  className={`rounded-xl ${tokens.panelBg} border-amber-500/40 px-4 py-3 flex items-center justify-center text-slate-400 text-sm italic`}
                >
                  Department Head role unassigned in Organogram configuration
                </div>
              )}

              {organogram.sectionHeads.length > 0 ? (
                <LeadershipSpotlightCard
                  employee={organogram.sectionHeads[0]}
                  tierLabel={
                    organogram.sectionHeadLabel ||
                    organogram.sectionHeads[0].roleLabel ||
                    'SECTION HEAD'
                  }
                  variant="section-head"
                />
              ) : (
                <div
                  className={`rounded-xl ${tokens.panelBg} border-blue-500/40 px-4 py-3 flex items-center justify-center text-slate-400 text-sm italic`}
                >
                  Section Head role unassigned in Organogram configuration
                </div>
              )}
            </div>
          )}

          {/* C. Full Auto-Scaled Non-Scrolling Organogram Hierarchy Canvas */}
          <div
            ref={viewportRef}
            className={`flex-1 min-h-0 rounded-xl ${tokens.panelBg} relative overflow-hidden flex items-center justify-center p-2`}
          >
            {organogram.roots.length === 0 ? (
              <p className="text-slate-400 text-sm font-semibold">
                Configure role hierarchy in Administration → System Settings to display the Organogram tree.
              </p>
            ) : (
              <div
                style={{
                  transform: `scale(${fitScale})`,
                  transformOrigin: 'center center',
                }}
              >
                <div
                  ref={contentRef}
                  className="flex flex-wrap items-start justify-center gap-8"
                >
                  {organogram.roots.map((rootNode) => (
                    <TVHierarchyBranch
                      key={rootNode.roleId}
                      node={rootNode}
                      showDesignation={organogram.general.showDesignation}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
