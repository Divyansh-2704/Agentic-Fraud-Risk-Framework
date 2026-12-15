// Arabic wording of the case report: every fixed text the system itself produces (labels, statuses, drop-down values,
// workflow actions, routing explanations). Text typed by people is translated separately (services/translate.ts).

/** Labels and fixed sentences of the report. The keys are the English wording, so a missing translation is a type error. */
export const LABELS = {
  'Fraud Prevention & Investigation': 'منع الاحتيال والتحقيق فيه',
  // titles
  'Interim fraud investigation report': 'تقرير مرحلي عن التحقيق في الاحتيال', 'Final fraud investigation report': 'التقرير النهائي للتحقيق في الاحتيال',
  'Interim whistleblower investigation report': 'تقرير مرحلي عن التحقيق في بلاغ مخالفات', 'Final whistleblower investigation report': 'التقرير النهائي للتحقيق في بلاغ مخالفات',
  'Fraud case closure report': 'تقرير إغلاق قضية احتيال',
  // header and notes
  'Case': 'القضية', 'Status': 'الحالة', 'Generated': 'تاريخ الإصدار', 'All times': 'جميع الأوقات بتوقيت',
  'Interim report: it covers the steps completed so far. Later sections are added as the case moves on.': 'تقرير مرحلي: يغطي الخطوات المنجزة حتى الآن، وتُضاف الأقسام اللاحقة مع تقدم القضية.',
  'CONFIDENTIAL. Prepared under the Chinese-wall policy. Do not share STR content with the customer.': 'سري. أُعد وفق سياسة الفصل بين المعلومات. يُحظر إطلاع العميل على محتوى بلاغ المعاملات المشبوهة.',
  // sections
  'Progress': 'مراحل سير القضية', 'Case summary': 'ملخص القضية', 'Background': 'خلفية القضية', 'Whistleblower allegation': 'البلاغ عن المخالفة', 'Parties involved': 'الأطراف المعنية',
  'Transactions': 'المعاملات', 'Financial impact': 'الأثر المالي', 'Investigation findings': 'نتائج التحقيق', 'Checklist status': 'حالة قائمة المهام', 'Recommendation': 'التوصية',
  'Evidence': 'الأدلة', 'Workflow history': 'سجل سير العمل',
  // table headings and fields
  'Field': 'البند', 'Value': 'القيمة', 'Step': 'المرحلة', 'By': 'بواسطة', 'Completed': 'تاريخ الإنجاز',
  'Case ID': 'رقم القضية', 'Entity': 'الكيان', 'Origin': 'المصدر', 'Customer': 'العميل', 'CIF': 'رقم العميل', 'Risk Category (L1 / L2)': 'فئة المخاطر (المستوى 1 / المستوى 2)', 'Risk title': 'عنوان المخاطر',
  'Complexity': 'درجة التعقيد', 'Created': 'تاريخ الإنشاء', 'Date reported to FP&I': 'تاريخ الإبلاغ إلى منع الاحتيال والتحقيق', 'Unit / Branch': 'الوحدة / الفرع', 'Fraud': 'احتيال',
  'Reportable in MIS': 'يُدرج في نظام المعلومات الإدارية', 'Reportable in OpRisk': 'يُدرج في نظام المخاطر التشغيلية',
  'Channel': 'القناة', 'Allegation': 'الادعاء', 'HR / Governance outcome': 'نتيجة الموارد البشرية / الحوكمة',
  'Type': 'النوع', 'Name': 'الاسم', 'Reference': 'المرجع', 'Suspect': 'مشتبه به', 'Blacklist': 'القائمة السوداء',
  'Date': 'التاريخ', 'Txn ID': 'رقم المعاملة', 'Amount': 'المبلغ', 'AED': 'بالدرهم الإماراتي', 'Beneficiary': 'المستفيد',
  'Attempted fraud': 'محاولة الاحتيال', 'Successful fraud': 'الاحتيال المكتمل', 'Near miss': 'احتيال تم تفاديه', 'Potential loss': 'الخسارة المحتملة', 'Gross loss': 'إجمالي الخسارة', 'Recovery': 'المبلغ المسترد',
  'Net loss (computed)': 'صافي الخسارة (محسوب)', 'Total exposure': 'إجمالي التعرض', 'Memo ref no.': 'الرقم المرجعي للمذكرة',
  'ID': 'الرقم', 'Item': 'المهمة', 'Owner': 'المسؤول', 'Target': 'التاريخ المستهدف', 'checklist': 'قائمة المهام',
  'Category': 'الفئة', 'Issue': 'المشكلة', 'Action': 'الإجراء', 'STR required': 'يلزم تقديم بلاغ معاملة مشبوهة',
  'Folder': 'المجلد', 'Document': 'المستند', 'Source': 'المصدر', 'Uploaded': 'تاريخ الرفع', 'When': 'الوقت', 'Who': 'المستخدم', 'Comment': 'التعليق',
  // values
  'Not provided': 'غير مُدخل', 'Yes': 'نعم', 'No': 'لا', 'None recorded.': 'لا يوجد.', 'No transactions selected (non-financial case).': 'لم تُحدد أي معاملات (قضية غير مالية).',
  'No findings were marked "Include in final report".': 'لم تُحدد أي نتائج لإدراجها في التقرير النهائي.', 'No checklist yet.': 'لا توجد قائمة مهام بعد.',
} as const
export type Label = keyof typeof LABELS

/** Values the system writes or offers in drop-downs. */
const VALUES: Record<string, string> = {
  // case statuses
  'Draft': 'مسودة', 'Submitted to FO Checker': 'محالة إلى مدقق عمليات الاحتيال', 'Return for re-work': 'معادة للاستكمال', 'Reject': 'مرفوضة', 'Approved and Closed (FO)': 'معتمدة ومغلقة (عمليات الاحتيال)',
  'Approved for Investigation': 'معتمدة للتحقيق', 'Investigation in progress': 'التحقيق جارٍ', 'Review in progress': 'المراجعة جارية', 'Pending Approval': 'بانتظار الاعتماد', 'Investigation Approved': 'تم اعتماد التحقيق',
  'Final report generated and closed': 'صدر التقرير النهائي وأُغلقت القضية', 'Case re-opened': 'أُعيد فتح القضية', 'Under Investigation': 'قيد التحقيق', 'Closed': 'مغلقة', 'Open': 'مفتوحة', 'Completed': 'مكتملة',
  // steps and their states
  'Fraud Ops Maker: case prepared': 'مُعِد القضية في عمليات الاحتيال: إعداد القضية', 'Fraud Ops Checker: case checked': 'مدقق عمليات الاحتيال: تدقيق القضية', 'FP&I Investigator: investigation': 'محقق منع الاحتيال: التحقيق',
  'FP&I Reviewer: review': 'مراجع منع الاحتيال: المراجعة', 'FP&I Approver: approval': 'معتمد منع الاحتيال: الاعتماد', 'FP&I: case created and routed': 'منع الاحتيال والتحقيق: إنشاء القضية وإحالتها',
  'HR / Governance: investigation': 'الموارد البشرية / الحوكمة: التحقيق', 'Case closed': 'إغلاق القضية',
  'In progress': 'جارية', 'Waiting to be picked up': 'بانتظار الاستلام', 'Not started': 'لم تبدأ', 'Not required': 'غير مطلوبة',
  // entity, origin, parties, sources, folders
  'Retail': 'الأفراد', 'Islamic': 'الإسلامي', 'Digital': 'الرقمي',
  'Alert decision': 'قرار بشأن تنبيه', 'CRM service request': 'طلب خدمة من نظام إدارة علاقات العملاء', 'Manual - FP&I': 'يدوي - منع الاحتيال والتحقيق', 'Manual - Fraud Ops': 'يدوي - عمليات الاحتيال', 'Whistleblower report (FP&I)': 'بلاغ مخالفات (منع الاحتيال والتحقيق)',
  'Customer': 'عميل', 'Third party': 'طرف ثالث', 'Staff': 'موظف', 'System': 'النظام', 'Upload': 'مرفوع', 'Maktaba': 'مكتبة', 'system': 'النظام', 'System Administrator': 'مسؤول النظام',
  'General': 'عام', 'Account statements': 'كشوف الحسابات', 'Interview transcripts': 'محاضر المقابلات', 'Recordings': 'التسجيلات', 'Recall requests': 'طلبات الاسترجاع', 'Police reports': 'بلاغات الشرطة', 'Emails': 'رسائل البريد الإلكتروني',
  'Whistleblower': 'بلاغات المخالفات', 'Final Report': 'التقرير النهائي', 'Step reports': 'تقارير المراحل',
  // transaction types
  'UAEFTS transfer': 'تحويل عبر نظام UAEFTS', 'IPI instant payment': 'دفع فوري IPI', 'SWIFT transfer': 'تحويل سويفت', 'Card purchase': 'شراء بالبطاقة', 'ATM withdrawal': 'سحب من الصراف الآلي', 'Internal transfer': 'تحويل داخلي',
  // risk classification
  'Group Compliance': 'الامتثال على مستوى المجموعة', 'Cyber Security': 'الأمن السيبراني', 'External Fraud': 'احتيال خارجي', 'Card Fraud': 'احتيال البطاقات', 'Fraudulent Enquiries': 'استفسارات احتيالية', 'Advance Fee Scam': 'احتيال الرسوم المسبقة',
  'Internal Fraud': 'احتيال داخلي', 'Investment Scam': 'احتيال استثماري', 'Mule Account': 'حساب وسيط لنقل الأموال',
  'Regulatory / AML': 'تنظيمي / مكافحة غسل الأموال', 'Malware / Intrusion': 'برمجيات خبيثة / اختراق', 'Phishing / Vishing': 'تصيد إلكتروني / هاتفي', 'Account Takeover': 'الاستيلاء على الحساب', 'Card Not Present': 'بطاقة غير حاضرة', 'Card Present': 'بطاقة حاضرة',
  'Customer Enquiry': 'استفسار عميل', 'Advance Fee': 'رسوم مسبقة', 'Staff Misconduct': 'سوء سلوك موظف', 'Fake Investment': 'استثمار وهمي', 'Mule Network': 'شبكة حسابات وسيطة',
  'Sanctions exposure': 'التعرض للعقوبات', 'Suspicious structuring': 'تجزئة مشبوهة للمعاملات', 'Remote access trojan': 'برنامج خبيث للوصول عن بُعد', 'Credential theft': 'سرقة بيانات الدخول', 'Vishing - OTP disclosure': 'تصيد هاتفي - الإفصاح عن رمز التحقق',
  'Phishing link': 'رابط تصيد', 'Device swap': 'استبدال الجهاز', 'SIM swap': 'استبدال شريحة الهاتف', 'E-commerce compromise': 'اختراق في التجارة الإلكترونية', 'Skimming': 'نسخ بيانات البطاقة', 'Cloned card': 'بطاقة مستنسخة',
  'Unrecognised transaction enquiry': 'استفسار عن معاملة غير معروفة', 'Lottery / prize': 'يانصيب / جائزة', 'Romance scam': 'احتيال عاطفي', 'Inheritance': 'ميراث', 'Unauthorised access': 'وصول غير مصرح به', 'Collusion': 'تواطؤ',
  'Crypto platform': 'منصة عملات مشفرة', 'Forex platform': 'منصة تداول عملات أجنبية', 'Recruited mule': 'وسيط مُجنّد لنقل الأموال', 'Rented account': 'حساب مؤجَّر',
  // recommendation
  'People': 'الأفراد', 'Process': 'الإجراءات', 'Generic': 'عامة', 'Non-Generic': 'خاصة',
  'Weak customer authentication': 'ضعف التحقق من هوية العميل', 'Delayed hold on beneficiary': 'تأخر الحجز على حساب المستفيد', 'Training gap': 'قصور في التدريب', 'Rule gap in DSP': 'ثغرة في قواعد نظام DSP', 'Process control gap': 'ثغرة في ضوابط الإجراءات',
  'Third-party exposure': 'التعرض لمخاطر الأطراف الثالثة', 'Strengthen control': 'تعزيز الضوابط', 'Staff awareness session': 'جلسة توعية للموظفين', 'Tune DSP rule': 'ضبط قاعدة نظام DSP', 'Update procedure': 'تحديث الإجراء',
  'Customer awareness campaign': 'حملة توعية للعملاء', 'Disciplinary review': 'مراجعة تأديبية',
  // checklist templates
  'Obtain an understanding of the allegations': 'فهم الادعاءات', 'Determine estimated potential loss': 'تحديد الخسارة المحتملة المقدرة',
  'Obtain and review the procedure with respect to the activity / area': 'الحصول على الإجراء المتعلق بالنشاط / المجال ومراجعته', 'Determine type of evidences that needs to be obtained': 'تحديد نوع الأدلة المطلوب الحصول عليها',
  'Review the AODs': 'مراجعة مستندات AOD', 'Review the account statement': 'مراجعة كشف الحساب', 'Retrieve the video footages': 'استرجاع تسجيلات الفيديو', 'Determine and list individuals who should be interviewed': 'تحديد الأشخاص الواجب مقابلتهم وإعداد قائمة بهم',
  'Review staff file': 'مراجعة ملف الموظف', 'Review staff account': 'مراجعة حساب الموظف', 'Review customer account': 'مراجعة حساب العميل', 'Review third party account': 'مراجعة حساب الطرف الثالث',
  'SR resolution to ensure the process is correctly handled by the team': 'معالجة طلب الخدمة للتأكد من تعامل الفريق مع الإجراء بشكل صحيح', 'Creating a Physical File': 'إنشاء ملف ورقي',
  // workflow actions (audit trail)
  'Case created': 'أُنشئت القضية', 'Picked from pool': 'استُلمت من قائمة الانتظار', 'Checker approved': 'اعتمدها المدقق', 'Checker rejected': 'رفضها المدقق', 'Returned to Maker': 'أُعيدت إلى المُعِد',
  'Investigator returned to Maker': 'أعادها المحقق إلى المُعِد', 'Investigator approved Advance Fee Scam': 'اعتمد المحقق قضية احتيال الرسوم المسبقة', 'Submitted to Reviewer': 'أُحيلت إلى المراجع', 'Reviewer returned to Investigator': 'أعادها المراجع إلى المحقق',
  'Reviewer approved and closed': 'اعتمدها المراجع وأغلقها', 'Sent to Approver': 'أُرسلت إلى المعتمد', 'Approver returned for rework': 'أعادها المعتمد للاستكمال', 'Approver approved': 'اعتمدها المعتمد',
  'Routed to HR / Governance': 'أُحيلت إلى الموارد البشرية / الحوكمة', 'Whistleblower case closed': 'أُغلقت قضية البلاغ',
  'Auto-fill status at hand-over': 'حالة التعبئة الآلية عند التسليم', 'Checked auto-filled values': 'تم التحقق من القيم المعبأة آليًا', 'Final report generated and saved to the evidence vault': 'صدر التقرير النهائي وحُفظ في خزنة الأدلة',
  'Final report generated and emailed': 'صدر التقرير النهائي وأُرسل بالبريد الإلكتروني', 'Case disabled': 'عُطّلت القضية', 'Case enabled': 'فُعّلت القضية', 'Recovery entry submitted for checker approval': 'قُدم قيد استرداد لاعتماد المدقق',
  'Recovery approved: main case updated': 'اعتُمد الاسترداد وحُدّثت القضية', 'Recovery entry rejected': 'رُفض قيد الاسترداد',
  'Interim fraud investigation report sent by email': 'أُرسل التقرير المرحلي عن التحقيق في الاحتيال بالبريد الإلكتروني', 'Final fraud investigation report sent by email': 'أُرسل التقرير النهائي للتحقيق في الاحتيال بالبريد الإلكتروني',
  'Interim whistleblower investigation report sent by email': 'أُرسل التقرير المرحلي عن بلاغ المخالفات بالبريد الإلكتروني', 'Final whistleblower investigation report sent by email': 'أُرسل التقرير النهائي عن بلاغ المخالفات بالبريد الإلكتروني',
  'Fraud case closure report sent by email': 'أُرسل تقرير إغلاق قضية الاحتيال بالبريد الإلكتروني',
  // post-closure tasks, teams, routing rules
  'Op Risk Event': 'حدث مخاطر تشغيلية', 'Central Bank STR': 'بلاغ معاملة مشبوهة للمصرف المركزي', 'Generic Issue': 'مشكلة عامة', 'Non-Generic Issue': 'مشكلة خاصة',
  'Fraud Operations': 'عمليات الاحتيال', 'FP&I': 'منع الاحتيال والتحقيق', 'HR / Governance': 'الموارد البشرية / الحوكمة', 'Business unit': 'وحدة الأعمال', 'Compliance': 'الامتثال', 'Op Risk': 'المخاطر التشغيلية',
  'Group Compliance / Cyber security': 'الامتثال على مستوى المجموعة / الأمن السيبراني', 'External Fraud / Card Fraud / Fraudulent Enquiries': 'احتيال خارجي / احتيال البطاقات / استفسارات احتيالية',
  'Advance Fee Scam (amount vs X)': 'احتيال الرسوم المسبقة (المبلغ مقارنة بالحد X)', 'All other cases': 'جميع القضايا الأخرى',
}

const RECOVERY: Record<string, string> = { 'Beneficiary bank recall': 'استرجاع من بنك المستفيد', 'Lien release': 'فك الحجز', 'Customer refund': 'رد المبلغ إلى العميل', 'Insurance': 'التأمين', 'Legal recovery': 'استرداد قانوني' }
const TASK_STEP: Record<string, string> = { push: 'إرسال', complete: 'إكمال', delegate: 'تفويض', save: 'حفظ' }
const val = (s: string) => arabicValue(s) ?? s
const list = (s: string) => s.split(', ').map(val).join('، ')

/** Sentences the system builds around values. Order matters: the first match wins. */
const PATTERNS: [RegExp, (m: string[]) => string][] = [
  [/^Origin: (.+)$/, (m) => `المصدر: ${val(m[1])}`],
  [/^Assigned to (.+)$/, (m) => `أُسندت إلى ${m[1]}`],
  [/^Auto-filled (\d+) field\(s\) \(rules\)$/, (m) => `تعبئة آلية لعدد ${m[1]} من الحقول (وفق القواعد)`],
  [/^Evidence removed: (.+) \((.+)\)$/, (m) => `أُزيل مستند: ${m[1]} (${val(m[2])})`],
  [/^Co-investigator added: (.+)$/, (m) => `أُضيف محقق مشارك: ${m[1]}`],
  [/^Co-reviewer added: (.+)$/, (m) => `أُضيف مراجع مشارك: ${m[1]}`],
  [/^Co-investigation finished$/, () => 'أنهى المحقق المشارك عمله'],
  [/^Co-review finished$/, () => 'أنهى المراجع المشارك عمله'],
  [/^Co-investigation re-opened own work$/, () => 'أعاد المحقق المشارك فتح عمله'],
  [/^Co-review re-opened own work$/, () => 'أعاد المراجع المشارك فتح عمله'],
  [/^Post-completion tasks allocated: (.+)$/, (m) => `وُزعت مهام ما بعد الإغلاق: ${list(m[1])}`],
  [/^Post-completion task (.+): (push|complete|delegate|save)$/, (m) => `مهمة ما بعد الإغلاق ${val(m[1])}: ${TASK_STEP[m[2]]}`],
  [/^To: (.+)$/, (m) => `إلى: ${list(m[1])}`],
  [/^Confidentiality warning confirmed by (.+) for: (.+) \(cannot view whistleblower cases\)\.$/, (m) => `أكد ${m[1]} تحذير السرية بشأن: ${list(m[2])} (لا يمكنهم الاطلاع على قضايا بلاغات المخالفات).`],
  [/^Ref (\S+)$/, (m) => `المرجع ${m[1]}`],
  [/^AED ([\d.,]+) via (.+)$/, (m) => `AED ${m[1]} عبر ${RECOVERY[m[2]] ?? m[2]}`],
  [/^Email date recorded: (.+)$/, (m) => `تاريخ الإرسال المسجل: ${m[1]}`],
  [/^(\d+) auto-filled value\(s\) accepted \((\d+) marked checked, (\d+) not checked\), (\d+) changed by the user(?:; (\d+) auto-added row\(s\) not checked)?\.$/,
    (m) => `قُبل ${m[1]} من القيم المعبأة آليًا (${m[2]} تم التحقق منها، ${m[3]} لم يتم التحقق منها)، وغيّر المستخدم ${m[4]}${m[5] ? `؛ و${m[5]} من الصفوف المضافة آليًا لم يتم التحقق منها` : ''}.`],
  // routing explanations (workflow/routing.ts)
  [/^\[Routing (\w+)\] (.+?): route to the FP&I Investigator pool\.$/, (m) => `[قاعدة الإحالة ${m[1]}] ${val(m[2])}: تُحال إلى قائمة محققي منع الاحتيال.`],
  [/^\[Routing (\w+)\] (.+?): close the case at Fraud Ops\.$/, (m) => `[قاعدة الإحالة ${m[1]}] ${val(m[2])}: تُغلق القضية لدى عمليات الاحتيال.`],
  [/^\[Routing (\w+)\] (.+?): close the case and email (.+)\.$/, (m) => `[قاعدة الإحالة ${m[1]}] ${val(m[2])}: تُغلق القضية ويُرسل بريد إلكتروني إلى ${m[3]}.`],
  [/^\[Routing (\w+)\] (.+?): successful fraud AED ([\d.,]+) is (above|at or below) X = AED ([\d.,]+), so (send|close).*$/,
    (m) => `[قاعدة الإحالة ${m[1]}] ${val(m[2])}: مبلغ الاحتيال المكتمل AED ${m[3]} ${m[4] === 'above' ? 'أعلى من' : 'يساوي أو أقل من'} الحد AED ${m[5]}، لذا ${m[6] === 'send' ? 'تُحال إلى قائمة محققي منع الاحتيال' : 'تُغلق القضية'}.`],
  // "<action> (<status on the way>)"
  [/^(.+) \((Investigation Approved)\)$/, (m) => `${val(m[1])} (${val(m[2])})`],
]

/** The Arabic for a text the system produced, or null when it is not one (typed by a person, or a custom drop-down value). */
export function arabicValue(text: string): string | null {
  const t = text.trim()
  if (Object.hasOwn(VALUES, t)) return VALUES[t]
  for (const [re, to] of PATTERNS) {
    const m = re.exec(t)
    if (m) return to(m)
  }
  return null
}
