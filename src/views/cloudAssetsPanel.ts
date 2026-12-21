import { cloudAssets } from '../core/cloudAssets';
import { formatAssetSizeKb } from '../core/cloudAssetsLogic';
import { cloudSync } from '../core/cloudSync';
import { icon } from '../core/icons';
import { escapeHtml } from '../core/logic';
import { showToast } from '../core/shell';
import {
  pullCustomCertTemplatesFromCloud,
  pushCustomCertTemplatesToCloud,
} from './appreciationCertsPanel';
import {
  pullCertOverlayProfilesFromCloud,
  pushCertOverlayProfilesToCloud,
} from './certOverlayPanel';
import {
  pullOfficialPrintPrefsFromCloud,
  pushOfficialPrintPrefsToCloud,
} from './officialTemplatesPanel';

export function buildCloudAssetsPanelHtml(): string {
  const stats = cloudAssets.getStats();
  const snap = cloudSync.snapshot;
  const user = snap.user;

  return `
    <section class="surface-card" id="cloud-assets-panel">
      <div class="section-head">
        <div>
          <h2 class="section-title">مزامنة المرفقات والقوالب وتفضيلات الطباعة</h2>
          <div class="meta-line">
            <span>قوالب الشهادات المرفوعة، إعدادات تخطيط الطباعة ومعايرة الطابعات، وثائق الأرشيف الممسوحة ضوئياً، وصور الطلاب</span>
          </div>
        </div>
        <span class="status-text ${user ? 'status-info' : 'status-warning'}">
          ${icon('upload', 14)}
          <span>${user ? (cloudAssets.lastSyncAt ? `آخر مزامنة: ${escapeHtml(cloudAssets.lastSyncAt)}` : 'جاهز للمزامنة') : 'تخزين محلي'}</span>
        </span>
      </div>

      <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(185px, 1fr)); gap: 10px; margin-top: 10px;">
        <div class="desk-tile" style="gap:4px; padding:12px;">
          <div class="meta-line">قوالب الشهادات المرفوعة</div>
          <div class="kpi-value tabular-nums">${stats.certTemplates}</div>
          <div class="meta-line">خلفيات A4 مضغوطة تلقائياً</div>
        </div>
        <div class="desk-tile" style="gap:4px; padding:12px;">
          <div class="meta-line">صور الطلاب</div>
          <div class="kpi-value tabular-nums">${stats.studentPhotos}</div>
          <div class="meta-line">تُرفع من ملف الطالب 360°</div>
        </div>
        <div class="desk-tile" style="gap:4px; padding:12px;">
          <div class="meta-line">وثائق الأرشيف الضوئية</div>
          <div class="kpi-value tabular-nums">${stats.archiveScans}</div>
          <div class="meta-line">صور أو ملفات PDF حتى 350 ك.ب</div>
        </div>
        <div class="desk-tile" style="gap:4px; padding:12px;">
          <div class="meta-line">مرفقات المعلمين والاختبارات</div>
          <div class="kpi-value tabular-nums">${stats.teacherDocs}</div>
          <div class="meta-line">أوراق اختبارات ومراجع PDF</div>
        </div>
        <div class="desk-tile" style="gap:4px; padding:12px;">
          <div class="meta-line">إجمالي الحجم المحلي</div>
          <div class="kpi-value">${escapeHtml(formatAssetSizeKb(stats.totalBytes))}</div>
          <div class="meta-line">المتزامن سحابياً: <span class="tabular-nums">${stats.syncedCount} / ${stats.totalCount}</span></div>
        </div>
      </div>

      <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px; margin-top:12px;">
        <div class="meta-line" style="line-height:1.6;">
          <span>تُحفظ المرفقات في مجموعة فرعية مستقلة ومضغوطة داخل Firestore لضمان سرعة المزامنة بين الأجهزة دون استهلاك مساحة المتصفح النصية.</span>
        </div>
        <div class="toolbar-group">
          <button type="button" class="btn btn-sm btn-primary" id="ca-push-all-btn" ${!user ? 'disabled' : ''}>
            ${icon('upload', 14)}
            <span>رفع الكل للسحابة</span>
          </button>
          <button type="button" class="btn btn-sm" id="ca-pull-all-btn" ${!user ? 'disabled' : ''}>
            ${icon('refresh', 14)}
            <span>استرداد من السحابة</span>
          </button>
        </div>
      </div>
    </section>
  `;
}

export function bindCloudAssetsPanel(container: HTMLElement, rerender: () => void) {
  void container;
  document.getElementById('ca-push-all-btn')?.addEventListener('click', async () => {
    showToast('جاري رفع القوالب والصور والوثائق وتفضيلات الطباعة...');
    const tplRes = await pushCustomCertTemplatesToCloud();
    const assetRes = await cloudAssets.pushAllLocalAssets();
    await pushOfficialPrintPrefsToCloud();
    await pushCertOverlayProfilesToCloud();
    const totalUp = Math.max(assetRes.uploaded, tplRes.uploaded);
    showToast(
      assetRes.failed > 0
        ? `تم رفع ${totalUp} مرفق وتفضيلات الطباعة (تعذر ${assetRes.failed})`
        : `تم رفع ومزامنة ${totalUp} مرفق وتفضيلات الطباعة والمعايرة بنجاح`
    );
    rerender();
  });

  document.getElementById('ca-pull-all-btn')?.addEventListener('click', async () => {
    showToast('جاري استرداد المرفقات والقوالب وتفضيلات الطباعة من السحابة...');
    const tplRes = await pullCustomCertTemplatesFromCloud();
    const assetRes = await cloudAssets.pullAllCloudAssets();
    const prefsRes = await pullOfficialPrintPrefsFromCloud();
    const calibRes = await pullCertOverlayProfilesFromCloud();
    if (!assetRes.ok) {
      showToast(assetRes.error || 'تعذر الاسترداد من السحابة.');
      return;
    }
    const extraNotes: string[] = [];
    if (prefsRes.loaded) extraNotes.push('تفضيلات الطباعة');
    if (calibRes.loaded) extraNotes.push('معايرة الطابعات');
    if (tplRes.loaded > 0) extraNotes.push(`${tplRes.loaded} قالب شهادة`);
    showToast(
      extraNotes.length
        ? `تم استرداد ${assetRes.loaded} مرفق (${extraNotes.join('، ')})`
        : `تم استرداد ${assetRes.loaded} مرفق من السحابة`
    );
    rerender();
  });
}
