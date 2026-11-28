/**
 * FROSE Street — Multi-Language Staff UI (I18N-01)
 * Zero-dependency, CSP-safe i18n supporting English (en), Telugu (te), Hindi (hi), Tamil (ta).
 * Strictly uses .textContent and .placeholder for safe DOM updates.
 */
(function (global) {
  'use strict';

  var STORAGE_KEY = 'frose_ui_lang';
  var SUPPORTED_LANGS = [
    { code: 'en', label: 'English', nativeLabel: 'English' },
    { code: 'te', label: 'Telugu', nativeLabel: 'తెలుగు' },
    { code: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी' },
    { code: 'ta', label: 'Tamil', nativeLabel: 'தமிழ்' },
  ];

  var LOCALES = {
    en: {
      'nav.bill': 'Bill',
      'nav.orders': 'Orders',
      'nav.menu': 'Menu',
      'nav.payments': 'Payments',
      'nav.settings': 'Settings',
      'nav.kitchen_kds': 'Kitchen KDS',
      'nav.packaging': 'Packaging',
      'status.online': 'Online',
      'status.offline': 'Offline',
      'status.syncing': 'Syncing',
      'bill.search_placeholder': 'Search dishes...',
      'bill.add_dish': '+ Dish',
      'bill.current_order': 'Current Order',
      'bill.clear': 'Clear',
      'bill.dine_in': 'Dine-In',
      'bill.parcel': 'Parcel',
      'bill.total': 'Total',
      'bill.grand_total': 'Grand Total',
      'bill.proceed_payment': 'Proceed to Payment →',
      'bill.checkout': 'Checkout →',
      'bill.clear_cart': 'Clear Cart',
      'checkout.title': 'Checkout',
      'checkout.cash': '💵 Cash',
      'checkout.upi': '📱 UPI',
      'checkout.split': '⚡ Split',
      'checkout.exact': 'Exact',
      'checkout.cash_tendered': 'Cash Tendered (₹)',
      'checkout.cash_received_placeholder': 'Enter cash received',
      'checkout.change_due': 'Change Due',
      'checkout.pay_cash': 'Pay Cash',
      'checkout.upi_hint': 'Show your counter UPI QR and confirm manually on your Soundbox or Bank App.',
      'checkout.show_upi_qr': 'Show UPI QR',
      'checkout.cash_paid': 'Cash Paid (₹)',
      'checkout.upi_remainder': 'UPI Remainder',
      'checkout.split_confirm': 'Customer Paid UPI Remainder (Confirm on Soundbox/App)',
      'checkout.complete_split': '⚡ Complete Split Payment',
      'checkout.order_note_placeholder': 'Order note (optional, e.g. Less spicy)',
      'kds.cooking': 'COOKING',
      'kds.ready': 'READY',
      'kds.pending': 'Pending',
      'kds.awake': 'AWAKE',
      'kds.start_cooking': '🔥 Start Cooking',
      'kds.mark_ready': 'Mark Ready',
      'kds.parcel': '📦 PARCEL',
      'kds.dine_in': '🍽️ DINE-IN',
      'kds.edited': 'EDITED',
      'kds.toast_cooking': '🔥 Cooking Token #{token}',
      'kds.toast_ready': '✅ Order #{token} Marked Ready!',
      'pack.ready': 'READY',
      'pack.waiting': 'WAITING',
      'pack.served': 'SERVED',
      'pack.handed_over': 'Handed Over',
      'pack.ready_lane': 'Ready for Pickup',
      'pack.waiting_lane': 'Waiting for Kitchen',
      'pack.toast_served': '✅ Order #{token} Handed Over!',
      'pack.toast_ready': '🔔 Token #{token} is READY!',
      'settings.language_heading': 'Language / భాష / भाषा / மொழி',
      'settings.language_sub': 'Switch staff UI language across Billing, Kitchen & Packaging',
      'settings.appearance_heading': '3. Appearance & Theme',
      'payments.title': 'Payments & Galla',
      'payments.subtitle': 'Cash drawer tally, UPI receipts, and expenses',
      'payments.add_expense': '+ Add Expense',
      'payments.net_sales': 'Net Sales',
      'payments.cash_drawer': 'Cash in Drawer',
      'payments.upi_received': 'UPI Received',
      'payments.expenses': 'Expenses',
      'payments.export_sales_csv': 'Export Sales CSV (CA / GST)',
      'payments.export_expenses_csv': 'Export Expenses CSV',
      'payments.close_day': 'Close Day / Z-Report',
      'payments.view_z_report': 'View / Update Z-Report',
      'reports.period_today': 'Today',
      'reports.period_yesterday': 'Yesterday',
      'reports.period_week': 'This Week',
      'reports.period_month': 'This Month',
      'reports.period_custom': 'Custom Date',
      'reports.net_profit': 'Net Profit',
      'reports.download_pdf': 'Download PDF',
      'reports.download_docx': 'Download Word (.docx)',
      'reports.adjust_profit': 'Edit / Adjust (PIN)',
      'pin.title_verify': 'Enter 4-Digit Owner PIN',
      'pin.title_setup': 'Set 4-Digit Owner PIN',
      'dish.photo_label': 'Dish Photo',
      'dish.take_photo': 'Take Photo',
      'dish.choose_gallery': 'Choose from Gallery',
      'dish.no_photo': 'No photo attached (optional)',
      'pwa.update_available': 'New update available',
      'pwa.update_safe_sub': 'Offline orders & data stay safe',
      'pwa.update_now': 'Update Now',
      'pwa.updating': 'Updating...',
      'pwa.later': 'Later',
      'pwa.update_ready': 'Update ready',
      'pwa.app_version': 'App Version',
      'pwa.check_updates': 'Check for Updates',
      'pwa.checking': 'Checking...',
      'pwa.latest_version': "You're on the latest version",
      'status.offline_pending': 'Offline — {count} pending',
      'bill.all_items': 'All · {count} items',
      'bill.category_items': '{category} · {count} items',
      'bill.add_short': '+ Add',
      'bill.sold_out': 'Sold Out',
      'bill.from_price': 'From {price}',
      'bill.sizes_count': '{count} sizes',
      'bill.cart_summary': '{count} {unit} · {total}',
      'bill.item_singular': 'item',
      'bill.item_plural': 'items',
      'bill.custom_item': '+ Custom ₹',
      'bill.empty_cart': 'Cart is empty. Tap dishes to add.',
      'orders.title': 'Orders',
      'orders.subtitle': 'Live kitchen tickets, order editing, and history',
      'orders.active_queue': 'Active Queue',
      'orders.history_receipts': 'History & Receipts',
      'orders.search_placeholder': 'Search token #, receipt FS-..., or dish name',
      'menu.title': 'Menu Manager',
      'menu.add_category': '+ Category',
      'menu.add_item': '+ Add Item',
      'menu.search_placeholder': 'Search menu items...',
      'menu.all_count': 'All ({count})',
      'menu.available': 'Available',
      'menu.sold_out': 'Sold Out',
      'settings.title': 'Settings & Stall Profile',
      'settings.subscription_heading': '6. Subscription & Plan Status',
      'receipt.send_whatsapp': 'Send Bill WhatsApp',
      'receipt.copy_text': 'Copy Receipt Text',
      'receipt.wa_phone_title': 'Send Bill on WhatsApp',
      'receipt.wa_phone_hint': 'Enter customer’s 10-digit WhatsApp mobile number to send the thermal receipt image.',
      'receipt.wa_phone_label': 'Customer WhatsApp Number',
      'receipt.wa_phone_placeholder': '10-digit mobile number',
      'receipt.wa_phone_invalid': 'Enter a valid 10-digit Indian mobile number.',
      'receipt.wa_send_action': 'Send Thermal Receipt',
      'receipt.wa_image_ready': 'Thermal receipt PNG downloaded — attach and send in WhatsApp chat.',
      'receipt.wa_share_sent': 'Thermal receipt shared to WhatsApp.',
    },
    te: {
      'nav.bill': 'బిల్',
      'nav.orders': 'ఆర్డర్లు',
      'nav.menu': 'మెనూ',
      'nav.payments': 'చెల్లింపులు',
      'nav.settings': 'సెట్టింగ్స్',
      'nav.kitchen_kds': 'కిచెన్ KDS',
      'nav.packaging': 'ప్యాకేజింగ్',
      'status.online': 'ఆన్‌లైన్',
      'status.offline': 'ఆఫ్‌లైన్',
      'status.syncing': 'సింక్',
      'bill.search_placeholder': 'వంటకాలు వెతకండి...',
      'bill.add_dish': '+ వంటకం',
      'bill.current_order': 'ప్రస్తుత ఆర్డర్',
      'bill.clear': 'క్లియర్',
      'bill.dine_in': 'డైన్-ఇన్',
      'bill.parcel': 'పార్సెల్',
      'bill.total': 'మొత్తం',
      'bill.grand_total': 'గ్రాండ్ టోటల్',
      'bill.proceed_payment': 'చెల్లింపుకు వెళ్ళండి →',
      'bill.checkout': 'చెల్లించండి →',
      'bill.clear_cart': 'కార్ట్ ఖాళీ చేయండి',
      'checkout.title': 'చెల్లింపు',
      'checkout.cash': '💵 నగదు',
      'checkout.upi': '📱 UPI',
      'checkout.split': '⚡ స్ప్లిట్',
      'checkout.exact': 'సరిగ్గా',
      'checkout.cash_tendered': 'ఇచ్చిన నగదు (₹)',
      'checkout.cash_received_placeholder': 'అందుకున్న నగదు నమోదు చేయండి',
      'checkout.change_due': 'తిరిగి ఇవ్వాల్సిన చిల్లర',
      'checkout.pay_cash': 'నగదు చెల్లించండి',
      'checkout.upi_hint': 'కౌంటర్ UPI QR చూపించి సౌండ్‌బాక్స్ లేదా బ్యాంక్ యాప్‌లో నిర్ధారించండి.',
      'checkout.show_upi_qr': 'UPI QR చూపించు',
      'checkout.cash_paid': 'నగదు (₹)',
      'checkout.upi_remainder': 'మిగిలిన UPI',
      'checkout.split_confirm': 'కస్టమర్ UPI చెల్లించారు (సౌండ్‌బాక్స్‌లో నిర్ధారించండి)',
      'checkout.complete_split': '⚡ స్ప్లిట్ చెల్లింపు పూర్తి చేయండి',
      'checkout.order_note_placeholder': 'ఆర్డర్ సూచన (ఉదా. కారం తక్కువ)',
      'kds.cooking': 'వండుతోంది',
      'kds.ready': 'సిద్ధం',
      'kds.pending': 'పెండింగ్',
      'kds.awake': 'ఆన్',
      'kds.start_cooking': '🔥 వండటం ప్రారంభించు',
      'kds.mark_ready': 'సిద్ధంగా మార్క్ చేయండి',
      'kds.parcel': '📦 పార్సెల్',
      'kds.dine_in': '🍽️ డైన్-ఇన్',
      'kds.edited': 'సవరించబడింది',
      'kds.toast_cooking': '🔥 టోకెన్ #{token} వండుతోంది',
      'kds.toast_ready': '✅ ఆర్డర్ #{token} సిద్ధమైంది!',
      'pack.ready': 'సిద్ధం',
      'pack.waiting': 'వేచి ఉంది',
      'pack.served': 'అందించబడింది',
      'pack.handed_over': 'అందించబడింది',
      'pack.ready_lane': 'పికప్‌కు సిద్ధం',
      'pack.waiting_lane': 'కిచెన్ కోసం వేచి ఉంది',
      'pack.toast_served': '✅ ఆర్డర్ #{token} అందించబడింది!',
      'pack.toast_ready': '🔔 టోకెన్ #{token} సిద్ధంగా ఉంది!',
      'settings.language_heading': 'భాష (Language)',
      'settings.language_sub': 'బిల్లింగ్, కిచెన్ మరియు ప్యాకేజింగ్ భాషను మార్చండి',
      'settings.appearance_heading': '3. రూపాన్ని & థీమ్',
      'payments.title': 'చెల్లింపులు & గల్లా',
      'payments.subtitle': 'నగదు డ్రాయర్ లెక్క, UPI మరియు ఖర్చులు',
      'payments.add_expense': '+ ఖర్చు జోడించు',
      'payments.net_sales': 'నికర అమ్మకాలు',
      'payments.cash_drawer': 'డ్రాయర్‌లో నగదు',
      'payments.upi_received': 'అందిన UPI',
      'payments.expenses': 'ఖర్చులు',
      'payments.export_sales_csv': 'అమ్మకాల CSV డౌన్‌లోడ్ (CA / GST)',
      'payments.export_expenses_csv': 'ఖర్చుల CSV డౌన్‌లోడ్',
      'payments.close_day': 'రోజు ముగించు / Z-రిపోర్ట్',
      'payments.view_z_report': 'Z-రిపోర్ట్ చూడండి',
      'reports.period_today': 'ఈరోజు',
      'reports.period_yesterday': 'నిన్న',
      'reports.period_week': 'ఈ వారం',
      'reports.period_month': 'ఈ నెల',
      'reports.period_custom': 'కస్టమ్ తేదీ',
      'reports.net_profit': 'నికర లాభం',
      'reports.download_pdf': 'PDF డౌన్‌లోడ్',
      'reports.download_docx': 'Word (.docx) డౌన్‌లోడ్',
      'reports.adjust_profit': 'సవరించు (PIN)',
      'pin.title_verify': '4-అంకెల ఓనర్ PIN నమోదు చేయండి',
      'pin.title_setup': '4-అంకెల ఓనర్ PIN సెట్ చేయండి',
      'dish.photo_label': 'వంటకం ఫోటో',
      'dish.take_photo': 'ఫోటో తీయండి',
      'dish.choose_gallery': 'గ్యాలరీ నుండి ఎంచుకోండి',
      'dish.no_photo': 'ఫోటో లేదు (ఐచ్ఛికం)',
      'pwa.update_available': 'కొత్త అప్‌డేట్ అందుబాటులో ఉంది',
      'pwa.update_safe_sub': 'ఆఫ్‌లైన్ ఆర్డర్లు & డేటా సురక్షితంగా ఉంటాయి',
      'pwa.update_now': 'ఇప్పుడే అప్‌డేట్ చేయండి',
      'pwa.updating': 'అప్‌డేట్ అవుతోంది...',
      'pwa.later': 'తర్వాత',
      'pwa.update_ready': 'అప్‌డేట్ సిద్ధం',
      'pwa.app_version': 'యాప్ వెర్షన్',
      'pwa.check_updates': 'అప్‌డేట్‌ల కోసం తనిఖీ చేయండి',
      'pwa.checking': 'తనిఖీ చేస్తోంది...',
      'pwa.latest_version': 'మీరు తాజా వెర్షన్‌లో ఉన్నారు',
      'status.offline_pending': 'ఆఫ్‌లైన్ — {count} పెండింగ్',
      'bill.all_items': 'అన్నీ · {count} వంటకాలు',
      'bill.category_items': '{category} · {count} వంటకాలు',
      'bill.add_short': '+ జోడించు',
      'bill.sold_out': 'అయిపోయింది',
      'bill.from_price': '{price} నుండి',
      'bill.sizes_count': '{count} సైజులు',
      'bill.cart_summary': '{count} {unit} · {total}',
      'bill.item_singular': 'వంటకం',
      'bill.item_plural': 'వంటకాలు',
      'bill.custom_item': '+ కస్టమ్ ₹',
      'bill.empty_cart': 'కార్ట్ ఖాళీగా ఉంది. వంటకాలను ఎంచుకోండి.',
      'orders.title': 'ఆర్డర్లు',
      'orders.subtitle': 'లైవ్ కిచెన్ టికెట్లు, ఆర్డర్ సవరణ & చరిత్ర',
      'orders.active_queue': 'యాక్టివ్ క్యూ',
      'orders.history_receipts': 'చరిత్ర & రసీదులు',
      'orders.search_placeholder': 'టోకెన్ #, రసీదు లేదా వంటకం వెతకండి',
      'menu.title': 'మెనూ మేనేజర్',
      'menu.add_category': '+ వర్గం',
      'menu.add_item': '+ కొత్త వంటకం',
      'menu.search_placeholder': 'మెనూ వంటకాలు వెతకండి...',
      'menu.all_count': 'అన్నీ ({count})',
      'menu.available': 'అందుబాటులో',
      'menu.sold_out': 'అయిపోయింది',
      'settings.title': 'సెట్టింగ్స్ & స్టాల్ ప్రొఫైల్',
      'settings.subscription_heading': '6. సబ్‌స్క్రిప్షన్ & ప్లాన్',
      'receipt.send_whatsapp': 'వాట్సాప్‌లో బిల్లు పంపండి',
      'receipt.copy_text': 'రసీదు టెక్స్ట్ కాపీ చేయండి',
      'receipt.wa_phone_title': 'వాట్సాప్‌లో బిల్లు పంపండి',
      'receipt.wa_phone_hint': 'థర్మల్ రసీదు చిత్రాన్ని పంపడానికి కస్టమర్ 10-అంకెల వాట్సాప్ నంబర్‌ను నమోదు చేయండి.',
      'receipt.wa_phone_label': 'కస్టమర్ వాట్సాప్ నంబర్',
      'receipt.wa_phone_placeholder': '10-అంకెల మొబైల్ నంబర్',
      'receipt.wa_phone_invalid': 'సరైన 10-అంకెల భారత మొబైల్ నంబర్‌ను నమోదు చేయండి.',
      'receipt.wa_send_action': 'థర్మల్ రసీదు పంపండి',
      'receipt.wa_image_ready': 'థర్మల్ రసీదు PNG డౌన్‌లోడ్ అయింది — వాట్సాప్ చాట్‌లో జత చేసి పంపండి.',
      'receipt.wa_share_sent': 'థర్మల్ రసీదు వాట్సాప్‌కు షేర్ చేయబడింది.',
    },
    hi: {
      'nav.bill': 'बिल',
      'nav.orders': 'ऑर्डर',
      'nav.menu': 'मेनू',
      'nav.payments': 'भुगतान',
      'nav.settings': 'सेटिंग्स',
      'nav.kitchen_kds': 'किचन KDS',
      'nav.packaging': 'पैकेजिंग',
      'status.online': 'ऑनलाइन',
      'status.offline': 'ऑफ़लाइन',
      'status.syncing': 'सिंक',
      'bill.search_placeholder': 'डिश खोजें...',
      'bill.add_dish': '+ डिश',
      'bill.current_order': 'वर्तमान ऑर्डर',
      'bill.clear': 'साफ़ करें',
      'bill.dine_in': 'डाइन-इन',
      'bill.parcel': 'पार्सल',
      'bill.total': 'कुल',
      'bill.grand_total': 'कुल राशि',
      'bill.proceed_payment': 'भुगतान करें →',
      'bill.checkout': 'चेकआउट →',
      'bill.clear_cart': 'कार्ट खाली करें',
      'checkout.title': 'चेकआउट',
      'checkout.cash': '💵 नकद',
      'checkout.upi': '📱 UPI',
      'checkout.split': '⚡ स्प्लिट',
      'checkout.exact': 'पूरा',
      'checkout.cash_tendered': 'प्राप्त नकद (₹)',
      'checkout.cash_received_placeholder': 'प्राप्त नकद दर्ज करें',
      'checkout.change_due': 'वापसी छुट्टा',
      'checkout.pay_cash': 'नकद भुगतान',
      'checkout.upi_hint': 'काउंटर UPI QR दिखाएं और साउंडबॉक्स या बैंक ऐप पर पुष्टि करें।',
      'checkout.show_upi_qr': 'UPI QR दिखाएं',
      'checkout.cash_paid': 'नकद दिया (₹)',
      'checkout.upi_remainder': 'शेष UPI',
      'checkout.split_confirm': 'ग्राहक ने शेष UPI दिया (साउंडबॉक्स पर पुष्टि करें)',
      'checkout.complete_split': '⚡ स्प्लिट भुगतान पूरा करें',
      'checkout.order_note_placeholder': 'ऑर्डर नोट (जैसे कम तीखा)',
      'kds.cooking': 'पक रहा है',
      'kds.ready': 'तैयार',
      'kds.pending': 'लंबित',
      'kds.awake': 'चालू',
      'kds.start_cooking': '🔥 पकाना शुरू करें',
      'kds.mark_ready': 'तैयार चिह्नित करें',
      'kds.parcel': '📦 पार्सल',
      'kds.dine_in': '🍽️ डाइन-इन',
      'kds.edited': 'संपादित',
      'kds.toast_cooking': '🔥 टोकन #{token} पक रहा है',
      'kds.toast_ready': '✅ ऑर्डर #{token} तैयार है!',
      'pack.ready': 'तैयार',
      'pack.waiting': 'प्रतीक्षा',
      'pack.served': 'परोसा गया',
      'pack.handed_over': 'सौंपा गया',
      'pack.ready_lane': 'पिकअप के लिए तैयार',
      'pack.waiting_lane': 'किचन की प्रतीक्षा में',
      'pack.toast_served': '✅ ऑर्डर #{token} सौंपा गया!',
      'pack.toast_ready': '🔔 टोकन #{token} तैयार है!',
      'settings.language_heading': 'भाषा (Language)',
      'settings.language_sub': 'बिलिंग, किचन और पैकेजिंग की भाषा बदलें',
      'settings.appearance_heading': '3. थीम और दिखावट',
      'payments.title': 'भुगतान और गल्ला',
      'payments.subtitle': 'कैश ड्रॉअर हिसाब, UPI रसीदें और खर्च',
      'payments.add_expense': '+ खर्च जोड़ें',
      'payments.net_sales': 'शुद्ध बिक्री',
      'payments.cash_drawer': 'गल्ले में नकद',
      'payments.upi_received': 'प्राप्त UPI',
      'payments.expenses': 'खर्च',
      'payments.export_sales_csv': 'बिक्री CSV डाउनलोड (CA / GST)',
      'payments.export_expenses_csv': 'खर्च CSV डाउनलोड',
      'payments.close_day': 'दिन बंद करें / Z-रिపోर्ट',
      'payments.view_z_report': 'Z-रिपोर्ट देखें',
      'reports.period_today': 'आज',
      'reports.period_yesterday': 'कल',
      'reports.period_week': 'इस सप्ताह',
      'reports.period_month': 'इस महीने',
      'reports.period_custom': 'कस्टम तिथि',
      'reports.net_profit': 'शुद्ध लाभ',
      'reports.download_pdf': 'PDF डाउनलोड',
      'reports.download_docx': 'Word (.docx) डाउनलोड',
      'reports.adjust_profit': 'संपादित करें (PIN)',
      'pin.title_verify': '4-अंकीय ओनर PIN दर्ज करें',
      'pin.title_setup': '4-अंकीय ओनर PIN सेट करें',
      'dish.photo_label': 'डिश की फ़ोटो',
      'dish.take_photo': 'फ़ोटो खींचें',
      'dish.choose_gallery': 'गैलरी से चुनें',
      'dish.no_photo': 'कोई फ़ोटो नहीं (वैकल्पिक)',
      'pwa.update_available': 'नया अपडेट उपलब्ध है',
      'pwa.update_safe_sub': 'ऑफ़लाइन ऑर्डर और डेटा सुरक्षित रहेंगे',
      'pwa.update_now': 'अभी अपडेट करें',
      'pwa.updating': 'अपडेट हो रहा है...',
      'pwa.later': 'बाद में',
      'pwa.update_ready': 'अपडेट तैयार है',
      'pwa.app_version': 'ऐप वर्ज़न',
      'pwa.check_updates': 'अपडेट जांचें',
      'pwa.checking': 'जांचा जा रहा है...',
      'pwa.latest_version': 'आप नवीनतम वर्ज़न पर हैं',
      'status.offline_pending': 'ऑफ़लाइन — {count} लंबित',
      'bill.all_items': 'सभी · {count} आइटम',
      'bill.category_items': '{category} · {count} आइटम',
      'bill.add_short': '+ जोड़ें',
      'bill.sold_out': 'समाप्त',
      'bill.from_price': '{price} से',
      'bill.sizes_count': '{count} साइज़',
      'bill.cart_summary': '{count} {unit} · {total}',
      'bill.item_singular': 'आइटम',
      'bill.item_plural': 'आइटम',
      'bill.custom_item': '+ कस्टम ₹',
      'bill.empty_cart': 'कार्ट खाली है। जोड़ने के लिए डिश टैप करें।',
      'orders.title': 'ऑर्डर',
      'orders.subtitle': 'लाइव किचन टिकट, ऑर्डर संपादन और इतिहास',
      'orders.active_queue': 'सक्रिय कतार',
      'orders.history_receipts': 'इतिहास और रसीदें',
      'orders.search_placeholder': 'टोकन #, रसीद या डिश खोजें',
      'menu.title': 'मेनू प्रबंधक',
      'menu.add_category': '+ श्रेणी',
      'menu.add_item': '+ नया आइटम',
      'menu.search_placeholder': 'मेनू आइटम खोजें...',
      'menu.all_count': 'सभी ({count})',
      'menu.available': 'उपलब्ध',
      'menu.sold_out': 'समाप्त',
      'settings.title': 'सेटिंग्स और स्टॉल प्रोफ़ाइल',
      'settings.subscription_heading': '6. सब्सक्रिप्शन और प्लान',
      'receipt.send_whatsapp': 'WhatsApp पर बिल भेजें',
      'receipt.copy_text': 'रसीद टेक्स्ट कॉपी करें',
      'receipt.wa_phone_title': 'WhatsApp पर बिल भेजें',
      'receipt.wa_phone_hint': 'थर्मल रसीद इमेज भेजने के लिए ग्राहक का 10 अंकों का WhatsApp नंबर दर्ज करें।',
      'receipt.wa_phone_label': 'ग्राहक का WhatsApp नंबर',
      'receipt.wa_phone_placeholder': '10 अंकों का मोबाइल नंबर',
      'receipt.wa_phone_invalid': 'कृपया मान्य 10 अंकों का भारतीय मोबाइल नंबर दर्ज करें।',
      'receipt.wa_send_action': 'थर्मल रसीद भेजें',
      'receipt.wa_image_ready': 'थर्मल रसीद PNG डाउनलोड हो गई — WhatsApp चैट में अटैच करके भेजें।',
      'receipt.wa_share_sent': 'थर्मल रसीद WhatsApp पर शेयर की गई।',
    },
    ta: {
      'nav.bill': 'பில்',
      'nav.orders': 'ஆர்டர்கள்',
      'nav.menu': 'மெனு',
      'nav.payments': 'பணம்',
      'nav.settings': 'அமைப்புகள்',
      'nav.kitchen_kds': 'சமையலறை KDS',
      'nav.packaging': 'பேக்கேஜிங்',
      'status.online': 'ஆன்லைன்',
      'status.offline': 'ஆஃப்லைன்',
      'status.syncing': 'ஒத்திசைவு',
      'bill.search_placeholder': 'உணவைத் தேடு...',
      'bill.add_dish': '+ உணவு',
      'bill.current_order': 'தற்போதைய ஆர்டர்',
      'bill.clear': 'அழி',
      'bill.dine_in': 'உள்ளே உணவு',
      'bill.parcel': 'பார்சல்',
      'bill.total': 'மொத்தம்',
      'bill.grand_total': 'மொத்த தொகை',
      'bill.proceed_payment': 'பணம் செலுத்தவும் →',
      'bill.checkout': 'செலுத்தவும் →',
      'bill.clear_cart': 'கார்ட்டை காலி செய்',
      'checkout.title': 'பணம் செலுத்தல்',
      'checkout.cash': '💵 ரொக்கம்',
      'checkout.upi': '📱 UPI',
      'checkout.split': '⚡ பிரித்து',
      'checkout.exact': 'சரியாக',
      'checkout.cash_tendered': 'கொடுத்த ரொக்கம் (₹)',
      'checkout.cash_received_placeholder': 'பெற்ற ரொக்கத்தை உள்ளிடவும்',
      'checkout.change_due': 'மீதி சில்லறை',
      'checkout.pay_cash': 'ரொக்கம் செலுத்து',
      'checkout.upi_hint': 'UPI QR காட்டி சவுண்ட்பாக்ஸ் அல்லது வங்கி செயலியில் உறுதிப்படுத்தவும்.',
      'checkout.show_upi_qr': 'UPI QR காட்டு',
      'checkout.cash_paid': 'ரொக்கம் (₹)',
      'checkout.upi_remainder': 'மீதி UPI',
      'checkout.split_confirm': 'வாடிக்கையாளர் UPI செலுத்தினார் (சவுண்ட்பாக்ஸில் உறுதிப்படுத்தவும்)',
      'checkout.complete_split': '⚡ பிரித்த பணம் முடி',
      'checkout.order_note_placeholder': 'ஆர்டர் குறிப்பு (எ.கா. காரம் குறைவு)',
      'kds.cooking': 'சமைக்கிறது',
      'kds.ready': 'தயார்',
      'kds.pending': 'நிலுவை',
      'kds.awake': 'ஆன்',
      'kds.start_cooking': '🔥 சமைக்கத் தொடங்கு',
      'kds.mark_ready': 'தயார் எனக் குறி',
      'kds.parcel': '📦 பார்சல்',
      'kds.dine_in': '🍽️ உள்ளே',
      'kds.edited': 'திருத்தப்பட்டது',
      'kds.toast_cooking': '🔥 டோக்கன் #{token} சமைக்கிறது',
      'kds.toast_ready': '✅ ஆர்டர் #{token} தயார்!',
      'pack.ready': 'தயார்',
      'pack.waiting': 'காத்திருப்பு',
      'pack.served': 'வழங்கப்பட்டது',
      'pack.handed_over': 'ஒப்படைக்கப்பட்டது',
      'pack.ready_lane': 'எடுக்கத் தயார்',
      'pack.waiting_lane': 'சமையலறைக்காக காத்திருப்பு',
      'pack.toast_served': '✅ ஆர்டர் #{token} ஒப்படைக்கப்பட்டது!',
      'pack.toast_ready': '🔔 டோக்கன் #{token} தயாராக உள்ளது!',
      'settings.language_heading': 'மொழி (Language)',
      'settings.language_sub': 'பில்லிங், சமையலறை மற்றும் பேக்கேஜிங் மொழியை மாற்றவும்',
      'settings.appearance_heading': '3. தோற்றம் & தீம்',
      'payments.title': 'பணம் & கல்லா',
      'payments.subtitle': 'ரொக்கப் பெட்டி கணக்கு, UPI மற்றும் செலவுகள்',
      'payments.add_expense': '+ செலவு சேர்',
      'payments.net_sales': 'நிகர விற்பனை',
      'payments.cash_drawer': 'பெட்டியில் ரொக்கம்',
      'payments.upi_received': 'பெற்ற UPI',
      'payments.expenses': 'செலவுகள்',
      'payments.export_sales_csv': 'விற்பனை CSV பதிவிறக்கம் (CA / GST)',
      'payments.export_expenses_csv': 'செலவு CSV பதிவிறக்கம்',
      'payments.close_day': 'நாள் மூடு / Z-அறிக்கை',
      'payments.view_z_report': 'Z-அறிக்கை பார்',
      'reports.period_today': 'இன்று',
      'reports.period_yesterday': 'நேற்று',
      'reports.period_week': 'இந்த வாரம்',
      'reports.period_month': 'இந்த மாதம்',
      'reports.period_custom': 'தனிப்பயன் தேதி',
      'reports.net_profit': 'நிகர லாபம்',
      'reports.download_pdf': 'PDF பதிவிறக்கம்',
      'reports.download_docx': 'Word (.docx) பதிவிறக்கம்',
      'reports.adjust_profit': 'திருத்து (PIN)',
      'pin.title_verify': '4-இலக்க உரிமையாளர் PIN உள்ளிடவும்',
      'pin.title_setup': '4-இலக்க உரிமையாளர் PIN அமைக்கவும்',
      'dish.photo_label': 'உணவு புகைப்படம்',
      'dish.take_photo': 'புகைப்படம் எடு',
      'dish.choose_gallery': 'கேலரியில் தேர்வு செய்',
      'dish.no_photo': 'புகைப்படம் இல்லை (விருப்பம்)',
      'pwa.update_available': 'புதிய அப்டேட் உள்ளது',
      'pwa.update_safe_sub': 'ஆஃப்லைன் ஆர்டர்கள் & தரவு பாதுகாப்பாக இருக்கும்',
      'pwa.update_now': 'இப்போதே அப்டேட் செய்',
      'pwa.updating': 'அப்டேட் ஆகிறது...',
      'pwa.later': 'பிறகு',
      'pwa.update_ready': 'அப்டேட் தயார்',
      'pwa.app_version': 'செயலி பதிப்பு',
      'pwa.check_updates': 'அப்டேட் சரிபார்',
      'pwa.checking': 'சரிபார்க்கிறது...',
      'pwa.latest_version': 'நீங்கள் சமீபத்திய பதிப்பில் உள்ளீர்கள்',
      'status.offline_pending': 'ஆஃப்லைன் — {count} நிலுவை',
      'bill.all_items': 'அனைத்தும் · {count} உணவுகள்',
      'bill.category_items': '{category} · {count} உணவுகள்',
      'bill.add_short': '+ சேர்',
      'bill.sold_out': 'தீர்ந்தது',
      'bill.from_price': '{price} முதல்',
      'bill.sizes_count': '{count} அளவுகள்',
      'bill.cart_summary': '{count} {unit} · {total}',
      'bill.item_singular': 'உணவு',
      'bill.item_plural': 'உணவுகள்',
      'bill.custom_item': '+ தனி ₹',
      'bill.empty_cart': 'கார்ட் காலியாக உள்ளது. உணவைத் தட்டவும்.',
      'orders.title': 'ஆர்டர்கள்',
      'orders.subtitle': 'நேரலை சமையலறை டிக்கெட், திருத்தம் & வரலாறு',
      'orders.active_queue': 'செயலில் உள்ளவை',
      'orders.history_receipts': 'வரலாறு & ரசீதுகள்',
      'orders.search_placeholder': 'டோக்கன் #, ரசீது அல்லது உணவு தேடு',
      'menu.title': 'மெனு மேலாளர்',
      'menu.add_category': '+ வகை',
      'menu.add_item': '+ புதிய உணவு',
      'menu.search_placeholder': 'மெனு உணவுகளைத் தேடு...',
      'menu.all_count': 'அனைத்தும் ({count})',
      'menu.available': 'கையிருப்பில்',
      'menu.sold_out': 'தீர்ந்தது',
      'settings.title': 'அமைப்புகள் & கடை சுயவிவரம்',
      'settings.subscription_heading': '6. சந்தா & திட்ட நிலை',
      'receipt.send_whatsapp': 'WhatsApp-இல் பில் அனுப்பு',
      'receipt.copy_text': 'ரசீது உரையை நகலெடு',
      'receipt.wa_phone_title': 'WhatsApp-இல் பில் அனுப்பு',
      'receipt.wa_phone_hint': 'தெர்மல் ரசீது படத்தை அனுப்ப வாடிக்கையாளரின் 10 இலக்க WhatsApp எண்ணை உள்ளிடவும்.',
      'receipt.wa_phone_label': 'வாடிக்கையாளர் WhatsApp எண்',
      'receipt.wa_phone_placeholder': '10 இலக்க மொபைல் எண்',
      'receipt.wa_phone_invalid': 'சரியான 10 இலக்க இந்திய மொபைல் எண்ணை உள்ளிடவும்.',
      'receipt.wa_send_action': 'தெர்மல் ரசீது அனுப்பு',
      'receipt.wa_image_ready': 'தெர்மல் ரசீது PNG பதிவிறக்கப்பட்டது — WhatsApp அரட்டையில் இணைத்து அனுப்பவும்.',
      'receipt.wa_share_sent': 'தெர்மல் ரசீது WhatsApp-இல் பகிரப்பட்டது.',
    },
  };

  function normalizeLang(code) {
    var c = String(code || '').trim().toLowerCase();
    return Object.prototype.hasOwnProperty.call(LOCALES, c) ? c : 'en';
  }

  function getLanguage() {
    try {
      var saved = global.localStorage && global.localStorage.getItem(STORAGE_KEY);
      return normalizeLang(saved || 'en');
    } catch (_) {
      return 'en';
    }
  }

  function t(key, vars) {
    var lang = getLanguage();
    var dict = LOCALES[lang] || LOCALES.en;
    var template = Object.prototype.hasOwnProperty.call(dict, key)
      ? dict[key]
      : (Object.prototype.hasOwnProperty.call(LOCALES.en, key) ? LOCALES.en[key] : key);

    if (!vars || typeof vars !== 'object') return template;
    return String(template).replace(/\{\{(\w+)\}\}|\{(\w+)\}/g, function (match, dblName, sglName) {
      var name = dblName || sglName;
      if (!Object.prototype.hasOwnProperty.call(vars, name)) return match;
      var val = vars[name];
      if (val === undefined || val === null) return '';
      return String(val);
    });
  }

  function parseNodeParams(node) {
    var raw = (node.dataset && node.dataset.i18nParams) || (node.getAttribute && node.getAttribute('data-i18n-params'));
    if (!raw) return null;
    try {
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  function applyTranslations(root) {
    var target = root || global.document;
    if (!target || typeof target.querySelectorAll !== 'function') return;

    try {
      if (global.document && global.document.documentElement) {
        global.document.documentElement.lang = getLanguage();
      }
    } catch (_) {}

    var nodes = target.querySelectorAll('[data-i18n]');
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      var key = (node.dataset && node.dataset.i18n) || (node.getAttribute && node.getAttribute('data-i18n'));
      if (key) {
        var params = parseNodeParams(node);
        var translated = params ? t(key, params) : t(key);
        if (params || !/\{\{?[a-zA-Z_][a-zA-Z0-9_.-]*\}?\}/.test(translated)) {
          node.textContent = translated;
        }
      }
    }

    var placeholders = target.querySelectorAll('[data-i18n-placeholder]');
    for (var j = 0; j < placeholders.length; j++) {
      var inp = placeholders[j];
      var pKey = (inp.dataset && inp.dataset.i18nPlaceholder) || (inp.getAttribute && inp.getAttribute('data-i18n-placeholder'));
      if (pKey) {
        inp.placeholder = t(pKey);
      }
    }
  }

  function setLanguage(code) {
    var normalized = normalizeLang(code);
    try {
      if (global.localStorage) {
        global.localStorage.setItem(STORAGE_KEY, normalized);
      }
    } catch (_) {}

    try {
      if (global.document && global.document.documentElement) {
        global.document.documentElement.lang = normalized;
      }
    } catch (_) {}

    applyTranslations(global.document);

    try {
      if (typeof global.dispatchEvent === 'function' && typeof global.CustomEvent === 'function') {
        global.dispatchEvent(new global.CustomEvent('frose:language-changed', { detail: { lang: normalized } }));
      }
    } catch (_) {}

    return normalized;
  }

  var api = {
    STORAGE_KEY: STORAGE_KEY,
    SUPPORTED_LANGS: SUPPORTED_LANGS,
    LOCALES: LOCALES,
    getLanguage: getLanguage,
    setLanguage: setLanguage,
    t: t,
    applyTranslations: applyTranslations,
  };

  global.FroseI18n = api;

  if (global.document && typeof global.document.addEventListener === 'function') {
    if (global.document.readyState === 'loading') {
      global.document.addEventListener('DOMContentLoaded', function () {
        applyTranslations(global.document);
      });
    } else {
      applyTranslations(global.document);
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
