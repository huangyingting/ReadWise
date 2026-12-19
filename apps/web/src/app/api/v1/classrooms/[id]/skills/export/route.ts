import { NextResponse } from "next/server";
import { endpoints } from "@readwise/contracts";
import { defineV1FileRoute } from "@/lib/api/define-route";
import { getScopedClassroomSkills } from "@/lib/analytics/classroom-access";
import { skillCellPercent, type ClassroomSkillMatrix, type SkillCell } from "@/lib/classroom/skills";
import { readingSkillLabel, standardCodeFor } from "@/lib/learning/reading-skills";
import { csvRows } from "@/lib/utils/csv";

type CsvCell = string | number;

function cellText(cell: SkillCell | undefined): string {
  const pct = skillCellPercent(cell);
  return pct === null ? "" : `${pct}% (${cell!.correct}/${cell!.total})`;
}

function buildCsv(matrix: ClassroomSkillMatrix): CsvCell[][] {
  const header: CsvCell[] = [
    "student",
    ...matrix.skills.map((skill) => `${standardCodeFor(skill)} ${readingSkillLabel(skill)}`),
  ];
  const rows: CsvCell[][] = [header];
  for (const student of matrix.students ?? []) {
    rows.push([
      student.name ?? student.email ?? student.studentId,
      ...matrix.skills.map((skill) => cellText(student.cells[skill])),
    ]);
  }
  rows.push(["Class", ...matrix.skills.map((skill) => cellText(matrix.classTotals[skill]))]);
  return rows;
}

/**
 * The classroom reading-skills matrix (#1302) as CSV. Org admins get class
 * totals only (same visibility rules as classroom analytics).
 */
export const GET = defineV1FileRoute(endpoints.exportClassroomSkills, async ({ params, session }) => {
  const { matrix } = await getScopedClassroomSkills({ classroomId: params.id, viewer: session.user });
  return new NextResponse(csvRows(buildCsv(matrix)), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="classroom-${params.id}-reading-skills.csv"`,
    },
  });
});
