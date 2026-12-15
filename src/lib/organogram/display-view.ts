import type {
  DigitalDisplayEmployeeProfile,
  DigitalDisplayOrganogramData,
  DigitalDisplayOrganogramNode,
} from '@/lib/digital-display/display-types'
import type { OrganogramPagePayload, OrganogramTreeNode } from '@/lib/organogram/types'

const DEPT_HEAD_REGEX = /department\s*head|dept\.?\s*head|head\s*of\s*(department|mcd)/i
const SECTION_HEAD_REGEX = /section\s*head|head\s*of\s*section/i

/**
 * Sanitizes existing Organogram tree strictly for TV presentation:
 * strips employee_id cleanly and dynamically resolves Department Head and Section Head nodes.
 */
export function buildDigitalDisplayOrganogramView(
  payload: OrganogramPagePayload
): DigitalDisplayOrganogramData {
  const flattenNodes: Array<{
    node: OrganogramTreeNode
    employees: DigitalDisplayEmployeeProfile[]
  }> = []

  const convertNode = (node: OrganogramTreeNode): DigitalDisplayOrganogramNode => {
    const cleanEmployees: DigitalDisplayEmployeeProfile[] = node.employees.map((emp) => ({
      id: emp.id,
      name: emp.name,
      role_id: emp.role_id,
      designation_name: emp.designation_name,
      avatar_url: emp.avatar_url,
      roleLabel: node.displayLabel,
    }))

    flattenNodes.push({ node, employees: cleanEmployees })

    return {
      roleId: node.roleId,
      roleName: node.roleName,
      displayLabel: node.displayLabel,
      parentRoleId: node.parentRoleId,
      displayOrder: node.displayOrder,
      level: node.level,
      employees: cleanEmployees,
      children: node.children.map(convertNode),
    }
  }

  const roots = payload.tree.roots.map(convertNode)

  const deptMatch = flattenNodes.filter(
    ({ node }) => DEPT_HEAD_REGEX.test(node.displayLabel) || DEPT_HEAD_REGEX.test(node.roleName)
  )
  const deptSource =
    deptMatch.length > 0 ? deptMatch : flattenNodes.filter(({ node }) => node.level === 0)

  const sectMatch = flattenNodes.filter(
    ({ node }) =>
      SECTION_HEAD_REGEX.test(node.displayLabel) || SECTION_HEAD_REGEX.test(node.roleName)
  )
  const deptRoleIds = new Set(deptSource.map((d) => d.node.roleId))
  const sectSource =
    sectMatch.length > 0
      ? sectMatch
      : flattenNodes.filter(
          ({ node }) => node.level === 1 && !deptRoleIds.has(node.roleId)
        )

  const departmentHeads = deptSource.flatMap((item) => item.employees)
  const sectionHeads = sectSource.flatMap((item) => item.employees)

  return {
    general: {
      ...payload.general,
      showEmployeeId: false,
    },
    departmentHeads,
    sectionHeads,
    departmentHeadLabel: deptSource[0]?.node.displayLabel || null,
    sectionHeadLabel: sectSource[0]?.node.displayLabel || null,
    roots,
    totalVisibleRoles: payload.tree.totalVisibleRoles,
    totalVisibleEmployees: payload.tree.totalVisibleEmployees,
    generatedAt: payload.generatedAt,
  }
}
