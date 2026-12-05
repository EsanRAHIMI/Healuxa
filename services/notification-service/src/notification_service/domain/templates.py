"""Localized template catalog (en / ar / fa).

Templates render from entity ids and enum values only — never free text, message bodies or health
information. Parameters are declared per template; unknown parameters are rejected. Enum parameters
(``status``) are translated through ``LABELS``; timestamps are formatted, everything else is refused.

Secret parameters (``reset_link``) are the one exception to "ids and enums only": a password reset
link. Their value is kept on the email delivery row only until it is sent (``Delivery.secret_params``),
never in the notification row, the inbox, a log line or an event. ``render`` replaces it with
``REDACTED`` unless the delivery worker asks to reveal it at send time.

Review status: Arabic and Persian strings are drafts pending native-speaker review. Templates whose
wording has legal, policy or clinical implications are flagged ``needs_professional_review`` and
carry that flag onto every notification rendered from them.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import datetime

LOCALES = ("en", "ar", "fa")
TRANSACTIONAL = "transactional"
MARKETING = "marketing"
CATEGORY_KIND = {
    "concierge": TRANSACTIONAL,
    "appointments": TRANSACTIONAL,
    "provider_account": TRANSACTIONAL,
    "account": TRANSACTIONAL,
    "marketing": MARKETING,
}

LABELS: dict[str, dict[str, dict[str, str]]] = {
    "commission_outcome": {
        "accepted": {"en": "accepted", "ar": "قَبِل", "fa": "تأیید کرد"},
        "declined": {"en": "declined", "ar": "رفض", "fa": "رد کرد"},
    },
    "staff_role": {
        "facility_admin": {"en": "Administrator", "ar": "مدير", "fa": "مدیر"},
        "scheduler": {"en": "Scheduler", "ar": "منسّق المواعيد", "fa": "هماهنگ‌کنندهٔ نوبت‌ها"},
        "billing": {"en": "Billing", "ar": "الفوترة", "fa": "مالی"},
    },
    "concierge_status": {
        "submitted": {"en": "Submitted", "ar": "تم الإرسال", "fa": "ثبت شد"},
        "triaged": {"en": "Under review", "ar": "قيد المراجعة", "fa": "در حال بررسی"},
        "assigned": {"en": "Assigned to a coordinator", "ar": "تم تعيين منسق", "fa": "به هماهنگ‌کننده سپرده شد"},
        "in_progress": {"en": "In progress", "ar": "قيد التنفيذ", "fa": "در حال انجام"},
        "awaiting_customer": {"en": "Waiting for your reply", "ar": "بانتظار ردك", "fa": "در انتظار پاسخ شما"},
        "arranged": {"en": "Arranged", "ar": "تم الترتيب", "fa": "هماهنگ شد"},
        "completed": {"en": "Completed", "ar": "مكتمل", "fa": "تکمیل شد"},
        "cancelled": {"en": "Cancelled", "ar": "ملغى", "fa": "لغو شد"},
        "escalated": {"en": "Escalated to a supervisor", "ar": "تم التصعيد إلى مشرف", "fa": "به سرپرست ارجاع شد"},
    },
    "provider_status": {
        "pending": {"en": "Pending", "ar": "قيد الانتظار", "fa": "در انتظار"},
        "active": {"en": "Active", "ar": "نشط", "fa": "فعال"},
        "suspended": {"en": "Suspended", "ar": "موقوف", "fa": "تعلیق‌شده"},
        "offboarded": {"en": "Offboarded", "ar": "منتهٍ", "fa": "خارج‌شده"},
    },
    "referral_category": {
        "lab": {"en": "Laboratory tests", "ar": "فحوصات مخبرية", "fa": "آزمایش‌ها"},
        "imaging": {"en": "Imaging", "ar": "تصوير طبي", "fa": "تصویربرداری"},
        "specialist": {"en": "Specialist visit", "ar": "زيارة أخصائي", "fa": "ویزیت متخصص"},
        "treatment": {"en": "Treatment", "ar": "علاج", "fa": "درمان"},
        "follow_up": {"en": "Follow-up visit", "ar": "زيارة متابعة", "fa": "ویزیت پیگیری"},
    },
    "referral_update": {
        "customer_accepted": {"en": "accepted by the customer", "ar": "قبلها العميل", "fa": "مشتری پذیرفت"},
        "customer_declined": {"en": "declined by the customer", "ar": "رفضها العميل", "fa": "مشتری نپذیرفت"},
        "recipient_accepted": {"en": "accepted by the receiving practice", "ar": "قبلتها الجهة المحال إليها", "fa": "مرکز مقصد پذیرفت"},
        "recipient_declined": {
            "en": "not available at the receiving practice",
            "ar": "غير متاحة لدى الجهة المحال إليها",
            "fa": "در مرکز مقصد امکان‌پذیر نیست",
        },
        "cancelled": {"en": "withdrawn", "ar": "تم سحبها", "fa": "لغو شد"},
        "booked": {"en": "booked", "ar": "تم الحجز", "fa": "رزرو شد"},
        "booking_released": {"en": "booking cancelled", "ar": "أُلغي الحجز", "fa": "رزرو لغو شد"},
        "completed": {"en": "completed", "ar": "اكتملت", "fa": "انجام شد"},
    },
    "affiliation_status": {
        "pending": {"en": "Pending", "ar": "قيد الانتظار", "fa": "در انتظار"},
        "active": {"en": "Active", "ar": "نشط", "fa": "فعال"},
        "declined": {"en": "Declined", "ar": "مرفوض", "fa": "ردشده"},
        "ended": {"en": "Ended", "ar": "منتهٍ", "fa": "پایان‌یافته"},
    },
}


@dataclass(frozen=True)
class Template:
    key: str
    category: str
    channels: tuple[str, ...]
    texts: dict[str, tuple[str, str]]  # locale -> (title, body)
    # param name -> "label:<LABELS key>" | "datetime" | "id" | "reset_link" (secret)
    params: dict[str, str] = field(default_factory=dict)
    needs_professional_review: bool = False
    #: security messages (password reset) ignore opt-outs: the person asked for them just now
    essential: bool = False
    #: a delivery carrying secret parameters is dropped (skipped, "expired") after this many seconds
    secret_ttl_seconds: int | None = None

    @property
    def kind(self) -> str:
        return CATEGORY_KIND[self.category]

    @property
    def has_secrets(self) -> bool:
        return any(kind in SECRET_KINDS for kind in self.params.values())


DEFAULT_CHANNELS = ("in_app", "push", "email")
SECRET_KINDS = frozenset({"reset_link", "invite_link", "claim_link", "verify_link"})
REDACTED = "[link hidden]"
_TOKEN = re.compile(r"^[A-Za-z0-9_-]{20,128}$")

_TEMPLATES = [
    Template(
        key="concierge.case_status_changed",
        category="concierge",
        channels=DEFAULT_CHANNELS,
        params={"status": "label:concierge_status"},
        texts={
            "en": ("Concierge request update", "Your concierge request is now: {status}."),
            "ar": ("تحديث طلب الكونسيرج", "حالة طلب الكونسيرج الخاص بك الآن: {status}."),
            "fa": ("به‌روزرسانی درخواست کانسیرج", "وضعیت درخواست کانسیرج شما اکنون: {status}."),
        },
    ),
    Template(
        key="concierge.case_assigned",
        category="concierge",
        channels=("in_app", "push"),
        texts={
            "en": ("New case assigned", "A concierge case has been assigned to you."),
            "ar": ("حالة جديدة مُسندة", "تم إسناد حالة كونسيرج إليك."),
            "fa": ("پرونده جدید", "یک پرونده کانسیرج به شما سپرده شد."),
        },
    ),
    Template(
        key="concierge.message_posted",
        category="concierge",
        channels=DEFAULT_CHANNELS,
        texts={
            "en": ("New message", "You have a new message about your concierge request. Open the app to read it."),
            "ar": ("رسالة جديدة", "لديك رسالة جديدة بخصوص طلب الكونسيرج. افتح التطبيق لقراءتها."),
            "fa": ("پیام جدید", "پیام جدیدی درباره درخواست کانسیرج شما دارید. برای خواندن آن برنامه را باز کنید."),
        },
    ),
    Template(
        key="catalog.provider_status_changed",
        category="provider_account",
        channels=("in_app", "email"),
        params={"status": "label:provider_status"},
        # Suspension / offboarding wording has contractual consequences.
        needs_professional_review=True,
        texts={
            "en": ("Provider profile status", "Your provider profile status changed to: {status}."),
            "ar": ("حالة ملف مقدم الخدمة", "تغيّرت حالة ملفك كمقدم خدمة إلى: {status}."),
            "fa": ("وضعیت پروفایل ارائه‌دهنده", "وضعیت پروفایل ارائه‌دهنده شما به {status} تغییر کرد."),
        },
    ),
    Template(
        key="catalog.affiliation_changed",
        category="provider_account",
        channels=("in_app", "email"),
        params={"status": "label:affiliation_status"},
        texts={
            "en": ("Affiliation update", "A facility affiliation is now: {status}."),
            "ar": ("تحديث الانتساب", "حالة انتساب المنشأة الآن: {status}."),
            "fa": ("به‌روزرسانی وابستگی", "وضعیت وابستگی به مرکز اکنون: {status} است."),
        },
    ),
    Template(
        key="appointment.requested",
        category="appointments",
        channels=("in_app", "email"),
        params={"scheduled_at": "datetime"},
        texts={
            "en": ("Appointment request received", "We received your appointment request for {scheduled_at}."),
            "ar": ("تم استلام طلب الموعد", "استلمنا طلب موعدك بتاريخ {scheduled_at}."),
            "fa": ("درخواست نوبت دریافت شد", "درخواست نوبت شما برای {scheduled_at} دریافت شد."),
        },
    ),
    Template(
        key="appointment.created",
        category="appointments",
        channels=DEFAULT_CHANNELS,
        params={"scheduled_at": "datetime"},
        texts={
            "en": ("Appointment booked", "Your appointment on {scheduled_at} is booked."),
            "ar": ("تم حجز الموعد", "تم حجز موعدك بتاريخ {scheduled_at}."),
            "fa": ("نوبت رزرو شد", "نوبت شما برای {scheduled_at} رزرو شد."),
        },
    ),
    Template(
        key="appointment.accepted",
        category="appointments",
        channels=DEFAULT_CHANNELS,
        params={"scheduled_at": "datetime"},
        texts={
            "en": ("Appointment confirmed", "Your provider confirmed your appointment on {scheduled_at}."),
            "ar": ("تم تأكيد الموعد", "أكّد مقدم الخدمة موعدك بتاريخ {scheduled_at}."),
            "fa": ("نوبت تأیید شد", "ارائه‌دهنده نوبت شما در {scheduled_at} را تأیید کرد."),
        },
    ),
    Template(
        key="appointment.declined",
        category="appointments",
        channels=DEFAULT_CHANNELS,
        params={"scheduled_at": "datetime"},
        texts={
            "en": (
                "Appointment not confirmed",
                "Your provider could not confirm the appointment on {scheduled_at}. You can choose another time.",
            ),
            "ar": ("لم يتم تأكيد الموعد", "تعذّر على مقدم الخدمة تأكيد الموعد بتاريخ {scheduled_at}. يمكنك اختيار وقت آخر."),
            "fa": ("نوبت تأیید نشد", "ارائه‌دهنده نتوانست نوبت {scheduled_at} را تأیید کند. می‌توانید زمان دیگری انتخاب کنید."),
        },
    ),
    Template(
        key="appointment.completed",
        category="appointments",
        channels=("in_app", "email"),
        params={"scheduled_at": "datetime"},
        texts={
            "en": ("Appointment completed", "Thank you — your appointment on {scheduled_at} is marked completed."),
            "ar": ("اكتمل الموعد", "شكرًا لك — تم تسجيل موعدك بتاريخ {scheduled_at} كمكتمل."),
            "fa": ("نوبت انجام شد", "سپاس — نوبت شما در {scheduled_at} انجام‌شده ثبت شد."),
        },
    ),
    Template(
        key="appointment.no_show",
        category="appointments",
        channels=("in_app", "email"),
        params={"scheduled_at": "datetime"},
        # Missed-appointment wording may carry fee/policy implications.
        needs_professional_review=True,
        texts={
            "en": ("Missed appointment", "Your appointment on {scheduled_at} was marked as missed. Contact us if this is wrong."),
            "ar": ("موعد فائت", "تم تسجيل موعدك بتاريخ {scheduled_at} كموعد فائت. تواصل معنا إذا كان ذلك غير صحيح."),
            "fa": ("نوبت از دست رفته", "نوبت شما در {scheduled_at} به‌عنوان غیبت ثبت شد. اگر اشتباه است با ما تماس بگیرید."),
        },
    ),
    # Lifecycle events added by appointment-service's branch (see consumers/handlers.py).
    Template(
        key="appointment.cancelled",
        category="appointments",
        channels=DEFAULT_CHANNELS,
        params={"scheduled_at": "datetime"},
        # Cancellation wording may carry fee/refund policy implications.
        needs_professional_review=True,
        texts={
            "en": ("Appointment cancelled", "Your appointment on {scheduled_at} was cancelled."),
            "ar": ("تم إلغاء الموعد", "تم إلغاء موعدك بتاريخ {scheduled_at}."),
            "fa": ("نوبت لغو شد", "نوبت شما در {scheduled_at} لغو شد."),
        },
    ),
    Template(
        key="appointment.rescheduled",
        category="appointments",
        channels=DEFAULT_CHANNELS,
        params={"scheduled_at": "datetime"},
        texts={
            "en": ("Appointment rescheduled", "Your appointment has moved to {scheduled_at}."),
            "ar": ("تم تغيير موعدك", "تم نقل موعدك إلى {scheduled_at}."),
            "fa": ("زمان نوبت تغییر کرد", "نوبت شما به {scheduled_at} منتقل شد."),
        },
    ),
    Template(
        key="appointment.expired",
        category="appointments",
        channels=("in_app", "email"),
        params={"scheduled_at": "datetime"},
        texts={
            "en": ("Appointment request expired", "Your appointment request for {scheduled_at} expired before it was confirmed."),
            "ar": ("انتهت صلاحية طلب الموعد", "انتهت صلاحية طلب موعدك بتاريخ {scheduled_at} قبل تأكيده."),
            "fa": ("درخواست نوبت منقضی شد", "درخواست نوبت شما برای {scheduled_at} پیش از تأیید منقضی شد."),
        },
    ),
    Template(
        key="appointment.reminder_due",
        category="appointments",
        channels=DEFAULT_CHANNELS,
        params={"scheduled_at": "datetime"},
        texts={
            "en": ("Appointment reminder", "Reminder: your appointment is on {scheduled_at}."),
            "ar": ("تذكير بالموعد", "تذكير: موعدك بتاريخ {scheduled_at}."),
            "fa": ("یادآوری نوبت", "یادآوری: نوبت شما در {scheduled_at} است."),
        },
    ),
    # Care coordination across providers (journey.referral_* and journey.milestone_unlocked). Bodies name
    # only the category and the change; the referral note never leaves transformation-engine.
    Template(
        key="journey.referral_new",
        category="appointments",
        channels=DEFAULT_CHANNELS,
        params={"category": "label:referral_category"},
        texts={
            "en": ("New referral in your journey", "You have been referred for: {category}. Open your journey to review it."),
            "ar": ("إحالة جديدة في رحلتك", "تمت إحالتك من أجل: {category}. افتح رحلتك لمراجعتها."),
            "fa": ("ارجاع جدید در مسیر شما", "برای {category} ارجاع داده شده‌اید. برای بررسی، مسیر خود را باز کنید."),
        },
    ),
    Template(
        key="journey.referral_received",
        category="appointments",
        channels=("in_app", "email"),
        params={"category": "label:referral_category"},
        texts={
            "en": ("New referral received", "A customer has been referred to you for: {category}. Open your portal to respond."),
            "ar": ("إحالة جديدة واردة", "تمت إحالة عميل إليكم من أجل: {category}. افتحوا البوابة للرد."),
            "fa": ("ارجاع جدید دریافت شد", "مشتری‌ای برای {category} به شما ارجاع داده شده است. برای پاسخ، پورتال را باز کنید."),
        },
    ),
    Template(
        key="journey.referral_updated",
        category="appointments",
        channels=("in_app", "email"),
        params={"category": "label:referral_category", "update": "label:referral_update"},
        texts={
            "en": ("Referral update", "{category} referral: {update}."),
            "ar": ("تحديث الإحالة", "إحالة {category}: {update}."),
            "fa": ("به‌روزرسانی ارجاع", "ارجاع {category}: {update}."),
        },
    ),
    Template(
        key="journey.referral_records_shared",
        category="appointments",
        channels=("in_app", "email"),
        params={"category": "label:referral_category"},
        texts={
            "en": ("Records shared with you", "A referred customer shared records with you for: {category}. Open shared records in your portal."),
            "ar": ("تمت مشاركة سجلات معكم", "شارك عميل مُحال سجلاته معكم من أجل: {category}. افتحوا السجلات المشتركة في البوابة."),
            "fa": ("سوابق با شما به اشتراک گذاشته شد", "مشتری ارجاع‌شده سوابق خود را برای {category} با شما به اشتراک گذاشت. سوابق مشترک را در پورتال ببینید."),
        },
    ),
    Template(
        key="journey.step_unlocked",
        category="appointments",
        channels=DEFAULT_CHANNELS,
        texts={
            "en": ("Next step ready", "A step in your journey is ready to book. Open your journey to continue."),
            "ar": ("الخطوة التالية جاهزة", "أصبحت خطوة في رحلتك جاهزة للحجز. افتح رحلتك للمتابعة."),
            "fa": ("مرحله بعد آماده است", "یکی از مراحل مسیر شما آماده رزرو است. برای ادامه، مسیر خود را باز کنید."),
        },
    ),
    Template(
        key="account.notice",
        category="account",
        channels=DEFAULT_CHANNELS,
        texts={
            "en": ("Account notice", "There is an update on your Healuxa account. Open the app for details."),
            "ar": ("إشعار الحساب", "يوجد تحديث على حسابك في Healuxa. افتح التطبيق لمعرفة التفاصيل."),
            "fa": ("اطلاعیه حساب", "حساب Healuxa شما به‌روزرسانی شده است. برای جزئیات برنامه را باز کنید."),
        },
    ),
    # Sent by provider-service to the other side of a doctor–business commission proposal.
    Template(
        key="commission.proposed",
        category="account",
        channels=("in_app", "email"),
        params={"facility": "text", "provider": "text", "share": "text"},
        texts={
            "en": (
                "New commission proposal: {facility} and {provider}",
                "A new split has been proposed between {facility} and {provider}: the business would receive {share} of what remains after Healuxa's commission.\n\n"
                "Open Commissions in your Healuxa portal to accept or decline it. Until you answer, the current split stays in force.",
            ),
            "ar": (
                "اقتراح عمولة جديد: {facility} و{provider}",
                "تم اقتراح تقسيم جديد بين {facility} و{provider}: تحصل المنشأة على {share} مما يتبقى بعد عمولة هيلوكسا.\n\n"
                "افتح صفحة العمولات في بوابتك على Healuxa لقبوله أو رفضه. حتى ترد، يبقى التقسيم الحالي ساريًا.",
            ),
            "fa": (
                "پیشنهاد جدید کمیسیون: {facility} و {provider}",
                "تقسیم جدیدی بین {facility} و {provider} پیشنهاد شده است: سهم مرکز {share} از مبلغ باقی‌مانده پس از کمیسیون هیلوکسا.\n\n"
                "برای تأیید یا رد، بخش کمیسیون‌ها را در پرتال Healuxa باز کنید. تا پاسخ شما، تقسیم فعلی معتبر است.",
            ),
        },
    ),
    Template(
        key="commission.answered",
        category="account",
        channels=("in_app", "email"),
        params={"facility": "text", "provider": "text", "share": "text", "outcome": "label:commission_outcome"},
        texts={
            "en": (
                "Commission proposal {outcome}: {facility} and {provider}",
                "The other side {outcome} your proposal for {facility} and {provider} (business share {share}).\n\n"
                "You can see the full history under Commissions in your Healuxa portal.",
            ),
            "ar": (
                "الرد على اقتراح العمولة: {facility} و{provider}",
                "الطرف الآخر {outcome} اقتراحك بشأن {facility} و{provider} (حصة المنشأة {share}).\n\n"
                "يمكنك رؤية السجل الكامل في صفحة العمولات في بوابتك على Healuxa.",
            ),
            "fa": (
                "پاسخ به پیشنهاد کمیسیون: {facility} و {provider}",
                "طرف مقابل پیشنهاد شما را برای {facility} و {provider} (سهم مرکز {share}) {outcome}.\n\n"
                "سوابق کامل را در بخش کمیسیون‌های پرتال Healuxa ببینید.",
            ),
        },
    ),
    # Requested by provider-service when a business invites someone (who may have no account yet). Email only.
    Template(
        key="facility.invitation",
        category="account",
        channels=("email",),
        params={"facility": "text", "role": "label:staff_role", "link": "invite_link"},
        essential=True,
        secret_ttl_seconds=14 * 24 * 3600,
        texts={
            "en": (
                "You're invited to join {facility} on Healuxa",
                "Hi,\n\n{facility} has invited you to join their team on Healuxa as {role}.\n\n"
                "Accept the invitation here (sign in or create an account with this e-mail address):\n\n{link}\n\n"
                "The link works once and expires in 14 days. If you weren't expecting this, you can ignore this email.\n\n"
                "The Healuxa team",
            ),
            "ar": (
                "دعوة للانضمام إلى {facility} على Healuxa",
                "مرحبًا،\n\nدعتك {facility} للانضمام إلى فريقها على Healuxa بدور {role}.\n\n"
                "اقبل الدعوة من هنا (سجّل الدخول أو أنشئ حسابًا بهذا البريد الإلكتروني):\n\n{link}\n\n"
                "يعمل الرابط مرة واحدة وتنتهي صلاحيته خلال 14 يومًا. إذا لم تكن تتوقع ذلك، يمكنك تجاهل هذه الرسالة.\n\n"
                "فريق Healuxa",
            ),
            "fa": (
                "دعوت به همکاری با {facility} در Healuxa",
                "سلام،\n\n{facility} شما را برای پیوستن به تیم خود در Healuxa با نقش {role} دعوت کرده است.\n\n"
                "دعوت را از اینجا بپذیرید (با همین ایمیل وارد شوید یا حساب بسازید):\n\n{link}\n\n"
                "این پیوند یک بار کار می‌کند و تا ۱۴ روز معتبر است. اگر انتظار این دعوت را نداشتید، این ایمیل را نادیده بگیرید.\n\n"
                "تیم Healuxa",
            ),
        },
    ),
    # Requested by provider-service when platform staff invite a doctor to take over their profile
    # (e.g. one loaded by a catalogue import). The person may have no account yet. Email only.
    Template(
        key="provider.claim",
        category="account",
        channels=("email",),
        params={"name": "text", "link": "claim_link"},
        essential=True,
        secret_ttl_seconds=14 * 24 * 3600,
        texts={
            "en": (
                "Manage your Healuxa profile: {name}",
                "Hi,\n\nHealuxa lists a professional profile for {name}. You're invited to take it over so you can "
                "keep it up to date and manage your work on Healuxa.\n\n"
                "Open this link and sign in, or create an account, with this e-mail address:\n\n{link}\n\n"
                "The link works once and expires in 14 days. If this isn't you, you can ignore this email.\n\n"
                "The Healuxa team",
            ),
            "ar": (
                "أدِر ملفك على Healuxa: {name}",
                "مرحبًا،\n\nيعرض Healuxa ملفًا مهنيًا باسم {name}. ندعوك لتولّي إدارته حتى تحدّثه وتدير عملك على Healuxa.\n\n"
                "افتح هذا الرابط وسجّل الدخول أو أنشئ حسابًا بهذا البريد الإلكتروني:\n\n{link}\n\n"
                "يعمل الرابط مرة واحدة وتنتهي صلاحيته خلال 14 يومًا. إذا لم يكن هذا أنت، يمكنك تجاهل هذه الرسالة.\n\n"
                "فريق Healuxa",
            ),
            "fa": (
                "مدیریت پروفایل شما در Healuxa: {name}",
                "سلام،\n\nدر Healuxa یک پروفایل حرفه‌ای به نام {name} ثبت شده است. از شما دعوت می‌کنیم مدیریت آن را بر عهده بگیرید "
                "تا آن را به‌روز نگه دارید و کارهایتان را در Healuxa مدیریت کنید.\n\n"
                "این پیوند را باز کنید و با همین ایمیل وارد شوید یا حساب بسازید:\n\n{link}\n\n"
                "این پیوند یک بار کار می‌کند و تا ۱۴ روز معتبر است. اگر این شما نیستید، این ایمیل را نادیده بگیرید.\n\n"
                "تیم Healuxa",
            ),
        },
    ),
    # Requested by identity-service (POST /v1/auth/password-reset). Email only: never the inbox or push.
    Template(
        key="account.password_reset",
        category="account",
        channels=("email",),
        params={"link": "reset_link"},
        essential=True,
        secret_ttl_seconds=1800,
        texts={
            "en": (
                "Reset your Healuxa password",
                "Hi,\n\nWe received a request to reset your Healuxa password. Choose a new one here:\n\n{link}\n\n"
                "The link works once and expires in 30 minutes. If you didn't ask for this, you can ignore this email.\n\n"
                "The Healuxa team",
            ),
            "ar": (
                "إعادة تعيين كلمة مرور Healuxa",
                "مرحبًا،\n\nتلقّينا طلبًا لإعادة تعيين كلمة مرورك في Healuxa. اختر كلمة مرور جديدة من هنا:\n\n{link}\n\n"
                "يعمل الرابط مرة واحدة وتنتهي صلاحيته خلال 30 دقيقة. إذا لم تطلب ذلك، يمكنك تجاهل هذه الرسالة.\n\n"
                "فريق Healuxa",
            ),
            "fa": (
                "بازنشانی رمز عبور Healuxa",
                "سلام،\n\nدرخواستی برای بازنشانی رمز عبور Healuxa شما دریافت کردیم. رمز تازه را از اینجا انتخاب کنید:\n\n{link}\n\n"
                "این پیوند یک بار کار می‌کند و تا ۳۰ دقیقه معتبر است. اگر شما درخواست نداده‌اید، این ایمیل را نادیده بگیرید.\n\n"
                "تیم Healuxa",
            ),
        },
    ),
    # Requested by identity-service (POST /v1/auth/email-verification). Email only: never the inbox or push.
    Template(
        key="account.email_verification",
        category="account",
        channels=("email",),
        params={"link": "verify_link"},
        essential=True,
        secret_ttl_seconds=86400,
        texts={
            "en": (
                "Confirm your e-mail for Healuxa",
                "Hi,\n\nPlease confirm that this e-mail address belongs to your Healuxa account:\n\n{link}\n\n"
                "The link works once and expires in 24 hours. If you didn't ask for this, you can ignore this email.\n\n"
                "The Healuxa team",
            ),
            "ar": (
                "أكّد بريدك الإلكتروني في Healuxa",
                "مرحبًا،\n\nيرجى تأكيد أن عنوان البريد الإلكتروني هذا يخص حسابك في Healuxa:\n\n{link}\n\n"
                "يعمل الرابط مرة واحدة وتنتهي صلاحيته خلال 24 ساعة. إذا لم تطلب ذلك، يمكنك تجاهل هذه الرسالة.\n\n"
                "فريق Healuxa",
            ),
            "fa": (
                "تأیید ایمیل شما در Healuxa",
                "سلام،\n\nلطفاً تأیید کنید که این نشانی ایمیل متعلق به حساب Healuxa شماست:\n\n{link}\n\n"
                "این پیوند یک بار کار می‌کند و تا ۲۴ ساعت معتبر است. اگر شما درخواست نداده‌اید، این ایمیل را نادیده بگیرید.\n\n"
                "تیم Healuxa",
            ),
        },
    ),
    Template(
        key="marketing.newsletter",
        category="marketing",
        channels=("in_app", "email"),
        texts={
            "en": ("News from Healuxa", "Discover what's new this month."),
            "ar": ("أخبار من Healuxa", "اكتشف الجديد هذا الشهر."),
            "fa": ("اخبار Healuxa", "تازه‌های این ماه را ببینید."),
        },
    ),
]

CATALOG: dict[str, Template] = {t.key: t for t in _TEMPLATES}


class TemplateError(ValueError):
    pass


def get_template(key: str) -> Template:
    try:
        return CATALOG[key]
    except KeyError:
        raise TemplateError(f"unknown template: {key}") from None


def _format_param(kind: str, value: object, locale: str, *, reveal: bool = False) -> str:
    if kind.startswith("label:"):
        labels = LABELS[kind.removeprefix("label:")]
        if not isinstance(value, str) or value not in labels:
            raise TemplateError(f"unsupported value {value!r}")
        return labels[value][locale]
    if kind == "datetime":
        if not isinstance(value, str):
            raise TemplateError("timestamp expected")
        try:
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError as exc:
            raise TemplateError(f"invalid timestamp {value!r}") from exc
        return parsed.strftime("%Y-%m-%d %H:%M UTC") if parsed.utcoffset() is not None else parsed.strftime("%Y-%m-%d %H:%M")
    if kind == "id":
        if not isinstance(value, str) or len(value) > 36:
            raise TemplateError("id expected")
        return value
    if kind == "text":
        # Short, non-sensitive text such as an organisation name: one line, at most 120 characters.
        if not isinstance(value, str) or not value.strip() or len(value) > 120 or "\n" in value or "\r" in value:
            raise TemplateError("short single-line text expected")
        return value.strip()
    if kind == "invite_link":
        if not isinstance(value, str) or not _TOKEN.match(value):
            raise TemplateError("invitation token expected")
        if not reveal:
            return REDACTED
        from notification_service.config import settings

        return f"{settings.site_url.rstrip('/')}/{locale}/facility/invite/{value}"
    if kind == "claim_link":
        if not isinstance(value, str) or not _TOKEN.match(value):
            raise TemplateError("invitation token expected")
        if not reveal:
            return REDACTED
        from notification_service.config import settings

        return f"{settings.site_url.rstrip('/')}/{locale}/provider/claim/{value}"
    if kind == "reset_link":
        if not isinstance(value, str) or not _TOKEN.match(value):
            raise TemplateError("reset token expected")
        if not reveal:
            return REDACTED
        from notification_service.config import settings

        return f"{settings.site_url.rstrip('/')}/{locale}/reset-password?token={value}"
    if kind == "verify_link":
        if not isinstance(value, str) or not _TOKEN.match(value):
            raise TemplateError("verification token expected")
        if not reveal:
            return REDACTED
        from notification_service.config import settings

        return f"{settings.site_url.rstrip('/')}/{locale}/verify-email?token={value}"
    raise TemplateError(f"unknown parameter kind {kind}")


def render(template: Template, locale: str, params: dict[str, object], *, reveal: bool = False) -> tuple[str, str]:
    """Rendered (title, body). Secret parameters stay ``REDACTED`` unless ``reveal`` (send time only)."""
    unknown = set(params) - set(template.params)
    if unknown:
        raise TemplateError(f"unknown parameters for {template.key}: {sorted(unknown)}")
    missing = set(template.params) - set(params)
    if missing:
        raise TemplateError(f"missing parameters for {template.key}: {sorted(missing)}")
    locale = locale if locale in template.texts else "en"
    values = {name: _format_param(kind, params[name], locale, reveal=reveal) for name, kind in template.params.items()}
    title, body = template.texts[locale]
    return title.format(**values), body.format(**values)
