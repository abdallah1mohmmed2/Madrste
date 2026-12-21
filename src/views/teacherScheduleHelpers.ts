import { normalizeArabic } from '../core/logic';
export { getTeacherProctoringDuties } from '../core/teacherPortalLogic';

export function normalizeArabicSafe(raw: string): string {
  return normalizeArabic(raw || '');
}
