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
      className={`relative ${sizeClass} aspect-[35/45] rounded-xl overflow-hidden border-2 ${ringClass} bg-white shrink-0 shadow-xs`}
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
        <div className="w-full h-full bg-gradient-to-br from-[#2563EB] to-[#7C3AED] flex items-center justify-center text-white font-black text-xl">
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
      className={`rounded-[18px] px-4 py-3 2xl:px-6 2xl:py-4 flex items-center gap-4 bg-white border border-l-4 shadow-[0_6px_22px_rgba(15,23,42,0.06)] ${
        isDept
          ? 'border-[#BFDBFE] border-l-[#2563EB]'
          : 'border-[#DDD6FE] border-l-[#8B5CF6]'
      }`}
    >
      <TVPortrait
        employee={employee}
        sizeClass="w-[68px] h-[88px] 2xl:w-[94px] 2xl:h-[120px]"
        ringClass={isDept ? 'border-[#2563EB]' : 'border-[#8B5CF6]'}
      />
      <div className="min-w-0 flex-1 space-y-1">
        <div
          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[clamp(10px,0.75vw,15px)] font-extrabold uppercase tracking-wider border ${
            isDept
              ? 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]'
              : 'bg-[#F5F3FF] text-[#6D28D9] border-[#DDD6FE]'
          }`}
        >
          {isDept ? (
            <Crown className="w-3.5 h-3.5 text-[#D97706]" />
          ) : (
            <Shield className="w-3.5 h-3.5 text-[#7C3AED]" />
          )}
          <span>{tierLabel}</span>
        </div>

        <h4 className="font-black text-[#17243B] text-[clamp(18px,1.3vw,28px)] leading-tight truncate">
          {employee.name}
        </h4>

        <p className="text-[clamp(12px,0.9vw,20px)] font-semibold text-[#475569] truncate">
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
  const topStrip =
    level === 0
      ? 'bg-[#2563EB]'
      : level === 1
      ? 'bg-[#8B5CF6]'
      : 'bg-[#14B8A6]'

  const roleColor =
    level === 0
      ? 'text-[#1D4ED8]'
      : level === 1
      ? 'text-[#6D28D9]'
      : 'text-[#0F766E]'

  const ringClass =
    level === 0
      ? 'border-[#BFDBFE]'
      : level === 1
      ? 'border-[#DDD6FE]'
      : 'border-[#99F6E4]'

  if (!employee) {
    return (
      <div className="w-[190px] px-3 py-2 rounded-xl border border-dashed border-[#CBD5E1] bg-white text-center text-xs text-[#64748B] italic">
        Vacant Position
      </div>
    )
  }

  return (
    <div className="w-[210px] 2xl:w-[245px] rounded-xl bg-white border border-[#E2E8F0] shadow-[0_3px_12px_rgba(15,23,42,0.06)] overflow-hidden">
      <div className={`h-1 w-full ${topStrip}`} />
      <div className="p-2.5 flex items-center gap-2.5">
        <TVPortrait
          employee={employee}
          sizeClass="w-[46px] h-[60px] 2xl:w-[56px] 2xl:h-[72px]"
          ringClass={ringClass}
        />
        <div className="min-w-0 flex-1">
          <span
            className={`block text-[9.5px] font-extrabold uppercase tracking-wider truncate ${roleColor}`}
          >
            {employee.roleLabel}
          </span>
          <p className="font-extrabold text-[#17243B] text-[13px] 2xl:text-[15px] leading-tight line-clamp-2">
            {employee.name}
          </p>
          {showDesignation && (
            <p className="text-[11px] 2xl:text-[12px] text-[#475569] font-medium truncate mt-0.5">
              {employee.designation_name || 'Staff Member'}
            </p>
          )}
        </div>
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
        <div className="rounded-2xl border border-[#CBD5E1] bg-white overflow-hidden shadow-[0_4px_16px_rgba(15,23,42,0.06)]">
          <div className="px-4 py-1.5 bg-gradient-to-r from-[#EFF6FF] via-[#F5F3FF] to-[#F8FAFC] flex items-center justify-between gap-4 border-b border-[#E2E8F0]">
            <span className="text-xs font-black uppercase tracking-wider text-[#17243B]">
              {node.displayLabel}
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-white text-[#1D4ED8] border border-[#BFDBFE]">
              <Users className="w-3 h-3" />
              {node.employees.length}
            </span>
          </div>
          <div
            className="p-2.5 grid gap-2 bg-[#F8FAFC]/60"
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
          <div className="w-[2px] h-4 bg-[#94A3B8]" />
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
                      <div className="absolute top-0 left-0 right-1/2 h-[2px] bg-[#94A3B8]" />
                    )}
                    {!isLast && (
                      <div className="absolute top-0 left-1/2 right-0 h-[2px] bg-[#94A3B8]" />
                    )}
                    <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[2px] h-4 bg-[#94A3B8]" />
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
    <div className="h-full w-full px-4 lg:px-6 2xl:px-8 py-3 2xl:py-4 flex flex-col gap-3 2xl:gap-4">
      {/* Screen Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0 rounded-2xl px-4 py-2.5 bg-gradient-to-r from-[#EEF2FF] via-[#EFF6FF] to-white border border-[#C7D2FE] border-l-4 border-l-[#2563EB] shadow-[0_2px_10px_rgba(37,99,235,0.06)]">
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="w-2 h-6 rounded-full bg-gradient-to-b from-[#2563EB] to-[#8B5CF6]" />
          <h2 className="font-black uppercase tracking-wider text-[#17243B] text-[clamp(16px,1.3vw,30px)]">
            DEPARTMENT LEADERSHIP &amp; ORGANIZATIONAL STRUCTURE
          </h2>
          {organogram?.general.showDepartment &&
            organogram.general.departmentName && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-white text-[#1D4ED8] border border-[#BFDBFE]">
                <Building2 className="w-3.5 h-3.5" />
                {organogram.general.departmentName}
              </span>
            )}
        </div>

        {organogram && (
          <div className="flex items-center gap-2.5 px-3 py-1 rounded-full bg-white border border-[#E2E8F0] text-[clamp(11px,0.78vw,16px)] font-extrabold text-[#334155]">
            <span>
              Roles:{' '}
              <span className="text-[#1D4ED8]">{organogram.totalVisibleRoles}</span>
            </span>
            <span className="text-[#CBD5E1]">•</span>
            <span>
              Active Team:{' '}
              <span className="text-[#6D28D9]">{organogram.totalVisibleEmployees}</span>
            </span>
          </div>
        )}
      </div>

      {/* Error / Empty Guard */}
      {payload.organogramError || !organogram ? (
        <div
          className={`flex-1 ${tokens.cardClass} flex flex-col items-center justify-center gap-3 text-center p-8`}
        >
          <AlertCircle className="w-10 h-10 text-[#D97706]" />
          <p className="text-lg font-extrabold text-[#17243B]">
            Organogram Currently Unavailable
          </p>
          <p className="text-sm text-[#475569] max-w-md">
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
                  className={`${tokens.cardClass} border-l-4 border-l-[#2563EB] px-4 py-3 flex items-center justify-center text-[#475569] text-sm italic`}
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
                  className={`${tokens.cardClass} border-l-4 border-l-[#8B5CF6] px-4 py-3 flex items-center justify-center text-[#475569] text-sm italic`}
                >
                  Section Head role unassigned in Organogram configuration
                </div>
              )}
            </div>
          )}

          {/* C. Full Auto-Scaled Non-Scrolling Organogram Hierarchy Canvas */}
          <div
            ref={viewportRef}
            className={`flex-1 min-h-0 ${tokens.cardClass} bg-gradient-to-b from-[#F8FAFC] to-white relative overflow-hidden flex items-center justify-center p-2`}
          >
            {organogram.roots.length === 0 ? (
              <p className="text-[#475569] text-sm font-semibold">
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
