import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  APP_EVENTS,
  applyDocumentLanguage,
  getLanguage,
  getLanguageMeta,
  isRtlLanguage,
  setLanguage as persistLanguage,
} from './appPreferences';

export type TranslationParams = Record<string, string | number>;
type TranslationDict = Record<string, string>;

const EN_DICT: TranslationDict = {
  // Navigation
  'nav.home': 'Home',
  'nav.notifications': 'Notifications',
  'nav.profile': 'Profile',
  'nav.primaryNavigation': 'Primary navigation',

  // Common
  'common.active': 'Active',
  'common.back': 'Back',
  'common.cancel': 'Cancel',
  'common.close': 'Close',
  'common.copy': 'Copy',
  'common.dismiss': 'Dismiss',
  'common.joining': 'Joining...',
  'common.loading': 'Loading...',
  'common.notAvailable': 'Not available',
  'common.notSet': 'Not set',
  'common.offline': 'Offline — changes will sync once connected',
  'common.open': 'Open',
  'common.restoreDefault': 'Restore Default',
  'common.retry': 'Retry',
  'common.save': 'Save',
  'common.search': 'Search',
  'common.selected': 'Selected',

  // Home Workspace
  'home.friends': 'Friends',
  'home.chats': 'Chats',
  'home.groups': 'Groups',
  'home.addFriend': 'Add Friend',
  'home.createGroup': 'Create Group',
  'home.join': 'Join',
  'home.message': 'Message',
  'home.openCoinCenter': 'Open Coin Center',
  'home.openProfile': 'Open Profile',
  'home.notificationShortcut': 'Notifications',
  'home.searchFriendsPlaceholder': 'Search friends by name or @username...',
  'home.searchChatsPlaceholder': 'Search direct messages...',
  'home.searchGroupsPlaceholder': 'Search groups and communities...',
  'home.foundCount': '{count} found',
  'home.noUsersFound': 'No users found',
  'home.noFriendsMatch': 'No friends match "{query}".',
  'home.noFriendsTitle': 'No friends yet',
  'home.noFriendsBody': 'Add players by username to start chatting and building streaks.',
  'home.directMessages': 'Direct Messages ({count})',
  'home.noDmsTitle': 'No direct messages yet',
  'home.noDmsBody': 'Start a conversation with any friend from your Friends tab.',
  'home.gifLabel': 'Sent a GIF',
  'home.stickerLabel': 'Sent a Sticker',
  'home.noMessagesYet': 'No messages yet',
  'home.serverHeroTitle': 'Build your gaming community',
  'home.serverHeroBody': 'Launch a structured space with voice channels, custom roles, and events.',
  'home.justToHangout': 'Just to hang out',
  'home.justToHangoutDesc': 'Private chat & voice rooms for your squad.',
  'home.forGaming': 'For gaming & teams',
  'home.forGamingDesc': 'Organized channels, LFG boards, and tournaments.',
  'home.createServer': 'Create Community',
  'home.haveInviteLink': 'Join via invite code',
  'home.yourGroups': 'Your Groups ({count})',
  'home.noGroupsTitle': 'No groups joined yet',
  'home.noGroupsBody': 'Create a new community or join an existing server below.',
  'home.joinCommunities': 'Discover Communities',
  'home.joinCommunitiesBody': 'Public gaming servers open for instant join.',
  'home.publicServerFallback': 'Public FLICK CHAT community server.',
  'home.onlineCount': '{count} online',
  'home.memberOne': '{count} member',
  'home.memberOther': '{count} members',
  'home.joinedGroup': 'Joined {name}',
  'home.joinRequestSent': 'Join request sent.',
  'home.joinGroupFailed': 'Unable to join group.',

  // Notifications
  'notif.title': 'Notifications',
  'notif.subtitle': 'Messages, friend requests, gifts, and community alerts',
  'notif.markAllRead': 'Mark all read',
  'notif.markAsRead': 'Mark read',
  'notif.clear': 'Clear',
  'notif.preferences': 'Preferences',
  'notif.all': 'All',
  'notif.messages': 'Messages',
  'notif.friendRequests': 'Friend Requests',
  'notif.groupInvitations': 'Group Invites',
  'notif.mentions': 'Mentions',
  'notif.system': 'System',
  'notif.caughtUp': "You're all caught up",
  'notif.caughtUpBody': 'New messages, friend requests, and group alerts appear here.',
  'notif.friendRequestAccepted': 'Your friend request was accepted!',
  'notif.accept': 'Accept',
  'notif.reject': 'Decline',
  'notif.openGift': 'Open Gift',

  // Profile, Shop & Coins
  'profile.shop': 'Shop',
  'shop.title': 'FLICK CHAT SHOP',
  'coins.title': 'Coin Center',
  'coins.dailyTasks': 'Daily Tasks',

  // Settings Hub
  'settings.title': 'Settings',
  'settings.section.account': 'Account',
  'settings.section.personalization': 'Personalization',
  'settings.section.messaging': 'Messaging',
  'settings.section.calling': 'Calling & Streaming',
  'settings.section.support': 'Support',
  'settings.section.session': 'Session',

  'settings.accountInfo.title': 'Account Information',
  'settings.accountInfo.sub': 'Name, username, email, phone, and region',
  'settings.securityPrivacy.title': 'Security & Privacy',
  'settings.securityPrivacy.sub': 'Profile visibility, blocked players, and password',
  'settings.activeSessions.title': 'Active Sessions',
  'settings.activeSessions.sub': 'Signed-in devices and session security',

  'settings.appLogo.title': 'App Logo',
  'settings.appLogo.sub': 'Choose your FLICK CHAT home emblem',
  'settings.chatBackground.title': 'Chat Background',
  'settings.chatBackground.sub': 'Customize conversation wallpaper',
  'settings.appearance.title': 'Appearance',
  'settings.appearance.sub': 'Theme mode, motion, and sound effects',
  'settings.language.title': 'Language',
  'settings.language.sub': 'App language & RTL layout support',

  'settings.chatSettings.title': 'Chat Settings',
  'settings.chatSettings.sub': 'Enter to send, compact spacing, and media previews',
  'settings.notifications.title': 'Notifications',
  'settings.notifications.sub': 'Push alerts, mentions, and DM previews',
  'settings.friendsRequests.title': 'Friends & Requests',
  'settings.friendsRequests.sub': 'Who can send friend requests and DMs',
  'settings.groups.title': 'Groups & Communities',
  'settings.groups.sub': 'Community invites and server defaults',

  'settings.videoQuality.title': 'Video Call Quality',
  'settings.videoQuality.sub': '2K, 4K, and 6K camera resolution presets',
  'settings.streamingQuality.title': 'Streaming Quality',
  'settings.streamingQuality.sub': 'Screen-share capture quality presets',
  'settings.callHistory.title': 'Call History',
  'settings.callHistory.sub': 'Recent voice and video calls',

  'settings.helpCenter.title': 'Help Center',
  'settings.helpCenter.sub': 'FAQs, troubleshooting, and safety',
  'settings.about.title': 'About FLICK CHAT',
  'settings.about.sub': 'App version, build info, and credits',

  'settings.ownerPanel.title': 'Owner Panel',
  'settings.ownerPanel.sub': 'Platform moderation, economy, and diagnostics',
  'settings.switchAccount.title': 'Switch Account',
  'settings.switchAccount.sub': 'Sign in with another saved account',
  'settings.logout.title': 'Log Out',
  'settings.logout.sub': 'Sign out of this device',

  // Account Info
  'account.name': 'Account Name',
  'account.username': 'Username',
  'account.email': 'Email',
  'account.phone': 'Mobile Number',
  'account.country': 'Country',
  'account.password': 'Password',
  'account.created': 'Account Creation Date',
  'account.uid': 'Firebase UID',

  // Security & Privacy
  'security.visibility': 'Profile Visibility',
  'security.public': 'Public',
  'security.friendsOnly': 'Friends Only',
  'security.private': 'Private',
  'security.showOnline': 'Show Online Status',
  'security.showOnlineSub': 'Allow friends to see when you are active on FLICK CHAT',
  'security.changePassword': 'Change Password',
  'security.blockedUsers': 'Blocked Users ({count})',
  'security.noBlockedUsers': 'You have not blocked any users.',
  'security.deleteAccountTitle': 'Delete Account',
  'security.deleteAccountSub': 'Permanently remove your profile, messages, and coin history.',

  // App Logo
  'logo.subtitle': 'Pick an emblem style for FLICK CHAT',
  'logo.livePreview': 'Live Preview',
  'logo.apply': 'Apply Logo',
  'logo.updated': 'App logo updated.',
  'logo.restored': 'Restored default FLICK CHAT logo.',

  // Chat Background
  'chatBg.title': 'Customize Chat Background',
  'chatBg.subtitle': 'Choose a custom wallpaper for conversations',
  'chatBg.defaultBlack': 'Default Black',
  'chatBg.defaultBlackSub': 'Signature high-contrast OLED background',
  'chatBg.custom': 'Custom Background',
  'chatBg.customSub': 'Upload JPG, PNG, or WEBP up to 4 MB',
  'chatBg.upload': 'Upload Image',
  'chatBg.chooseDifferent': 'Choose Different Image',
  'chatBg.restoreDefaultBlack': 'Restore Default Black',
  'chatBg.saved': 'Chat background saved.',
  'chatBg.restored': 'Chat background restored to default black.',

  // Appearance
  'appearance.subtitle': 'Choose your interface theme and visual comfort',
  'appearance.themeSection': 'Theme',
  'appearance.darkTitle': 'Dark Appearance',
  'appearance.darkDesc': 'A comfortable dark interface.',
  'appearance.lightTitle': 'Light Appearance',
  'appearance.lightDesc': 'A clean and bright interface.',
  'appearance.savedNotice': '{theme} applied.',
  'appearance.reducedMotion': 'Reduced Motion',
  'appearance.reducedMotionSub': 'Minimize animations and decorative motion effects',
  'appearance.soundEffects': 'Sound Effects',
  'appearance.soundEffectsSub': 'Play subtle UI and notification sounds',

  // Language
  'language.subtitle': 'Select your preferred app interface language',
  'language.currentLabel': 'Current Language',
  'language.allLanguages': 'All Languages',
  'language.searchPlaceholder': 'Search languages (e.g. English, اردو, العربية)...',
  'language.noResults': 'No languages matched "{query}".',
  'language.savedNotice': 'Language changed to {language}.',
  'language.rtlBadge': 'RTL',
  'language.ltrBadge': 'LTR',

  // Chat Settings
  'chatSettings.enterToSend': 'Enter to Send',
  'chatSettings.enterToSendSub': 'Send message immediately when pressing Enter',
  'chatSettings.compactMessages': 'Compact Messages',
  'chatSettings.compactMessagesSub': 'Reduce vertical spacing between consecutive messages',
  'chatSettings.linkPreviews': 'Link Previews',
  'chatSettings.linkPreviewsSub': 'Show rich cards for shared URLs',
  'chatSettings.autoPlayMedia': 'Auto-Play GIFs & Media',
  'chatSettings.autoPlayMediaSub': 'Animate GIFs and stickers automatically in chat',
};

const EXTRA_DICTS: Record<string, TranslationDict> = {
  ur: {
    'nav.home': 'ہوم',
    'nav.notifications': 'اطلاعات',
    'nav.profile': 'پروفائل',
    'nav.primaryNavigation': 'مرکزی نیویگیشن',
    'common.active': 'فعال',
    'common.back': 'واپس',
    'common.cancel': 'منسوخ کریں',
    'common.close': 'بند کریں',
    'common.copy': 'کاپی کریں',
    'common.dismiss': 'بند کریں',
    'common.joining': 'شامل ہو رہا ہے...',
    'common.loading': 'لوڈ ہو رہا ہے...',
    'common.notAvailable': 'دستیاب نہیں',
    'common.notSet': 'سیٹ نہیں',
    'common.offline': 'آف لائن — کنیکٹ ہونے پر تبدیلیاں محفوظ ہوں گی',
    'common.open': 'کھولیں',
    'common.restoreDefault': 'ڈیفالٹ بحال کریں',
    'common.retry': 'دوبارہ کوشش کریں',
    'common.save': 'محفوظ کریں',
    'common.search': 'تلاش کریں',
    'common.selected': 'منتخب',
    'home.friends': 'دوست',
    'home.chats': 'چیٹس',
    'home.groups': 'گروپس',
    'home.addFriend': 'دوست شامل کریں',
    'home.createGroup': 'گروپ بنائیں',
    'home.join': 'شامل ہوں',
    'home.message': 'پیغام',
    'home.openCoinCenter': 'کوائن سینٹر کھولیں',
    'home.openProfile': 'پروفائل کھولیں',
    'home.notificationShortcut': 'اطلاعات',
    'home.searchFriendsPlaceholder': 'نام یا @یوزرنیم سے دوست تلاش کریں...',
    'home.searchChatsPlaceholder': 'براہ راست پیغامات تلاش کریں...',
    'home.searchGroupsPlaceholder': 'گروپس اور کمیونٹیز تلاش کریں...',
    'home.foundCount': '{count} ملے',
    'home.noUsersFound': 'کوئی صارف نہیں ملا',
    'home.noFriendsMatch': '"{query}" سے کوئی دوست نہیں ملا۔',
    'home.noFriendsTitle': 'ابھی کوئی دوست نہیں',
    'home.noFriendsBody': 'چیٹ اور اسٹریک شروع کرنے کے لیے یوزرنیم سے دوست شامل کریں۔',
    'home.directMessages': 'براہ راست پیغامات ({count})',
    'home.noDmsTitle': 'ابھی کوئی پیغام نہیں',
    'home.noDmsBody': 'دوست ٹیب سے کسی بھی دوست کے ساتھ بات چیت شروع کریں۔',
    'home.gifLabel': 'GIF بھیجا',
    'home.stickerLabel': 'اسٹیکر بھیجا',
    'home.noMessagesYet': 'ابھی کوئی پیغام نہیں',
    'home.serverHeroTitle': 'اپنی گیمنگ کمیونٹی بنائیں',
    'home.serverHeroBody': 'وائس چینلز، رولز اور ایونٹس کے ساتھ اپنی جگہ بنائیں۔',
    'home.justToHangout': 'دوستوں کے ساتھ گپ شپ',
    'home.justToHangoutDesc': 'آپ کے اسکواڈ کے لیے نجی چیٹ اور وائس رومز۔',
    'home.forGaming': 'گیمنگ اور ٹیموں کے لیے',
    'home.forGamingDesc': 'منظم چینلز اور ٹورنامنٹس۔',
    'home.createServer': 'کمیونٹی بنائیں',
    'home.haveInviteLink': 'انوائٹ کوڈ سے شامل ہوں',
    'home.yourGroups': 'آپ کے گروپس ({count})',
    'home.noGroupsTitle': 'ابھی کوئی گروپ نہیں',
    'home.noGroupsBody': 'نئی کمیونٹی بنائیں یا نیچے موجود سرور میں شامل ہوں۔',
    'home.joinCommunities': 'کمیونٹیز دریافت کریں',
    'home.joinCommunitiesBody': 'فوری شمولیت کے لیے عوامی گیمنگ سرورز۔',
    'home.publicServerFallback': 'عوامی FLICK CHAT کمیونٹی سرور۔',
    'home.onlineCount': '{count} آن لائن',
    'home.memberOne': '{count} رکن',
    'home.memberOther': '{count} اراکین',
    'home.joinedGroup': '{name} میں شامل ہو گئے',
    'home.joinRequestSent': 'شمولیت کی درخواست بھیج دی گئی۔',
    'home.joinGroupFailed': 'گروپ میں شامل ہونا ناکام رہا۔',
    'notif.title': 'اطلاعات',
    'notif.subtitle': 'پیغامات، دوستی کی درخواستیں اور تحائف',
    'notif.markAllRead': 'سب پڑھا ہوا نشان زد کریں',
    'notif.markAsRead': 'پڑھا ہوا نشان زد کریں',
    'notif.clear': 'صاف کریں',
    'notif.preferences': 'ترجیحات',
    'notif.all': 'سب',
    'notif.messages': 'پیغامات',
    'notif.friendRequests': 'دوستی کی درخواستیں',
    'notif.groupInvitations': 'گروپ دعوت نامے',
    'notif.mentions': 'تذکرے',
    'notif.system': 'سسٹم',
    'notif.caughtUp': 'آپ تمام اطلاعات دیکھ چکے ہیں',
    'notif.caughtUpBody': 'نئے پیغامات اور درخواستیں یہاں ظاہر ہوں گی۔',
    'notif.friendRequestAccepted': 'دوستی کی درخواست قبول کر لی گئی',
    'notif.accept': 'قبول کریں',
    'notif.reject': 'مسترد کریں',
    'notif.openGift': 'تحفہ کھولیں',
    'profile.shop': 'شاپ',
    'shop.title': 'FLICK CHAT شاپ',
    'coins.title': 'کوائن سینٹر',
    'coins.dailyTasks': 'روزانہ کے کام',
    'settings.title': 'ترتیبات',
    'settings.section.account': 'اکاؤنٹ',
    'settings.section.personalization': 'ذاتی نوعیت',
    'settings.section.messaging': 'پیغام رسانی',
    'settings.section.calling': 'کالنگ اور اسٹریمنگ',
    'settings.section.support': 'مدد',
    'settings.section.session': 'سیشن',
    'settings.accountInfo.title': 'اکاؤنٹ کی معلومات',
    'settings.accountInfo.sub': 'نام، یوزرنیم، ای میل اور فون',
    'settings.securityPrivacy.title': 'سیکیورٹی اور پرائیویسی',
    'settings.securityPrivacy.sub': 'پروفائل مرئیت اور پاس ورڈ',
    'settings.activeSessions.title': 'فعال سیشنز',
    'settings.activeSessions.sub': 'لاگ ان ڈیوائسز اور سیکیورٹی',
    'settings.appLogo.title': 'ایپ لوگو',
    'settings.appLogo.sub': 'اپنا پسندیدہ لوگو منتخب کریں',
    'settings.chatBackground.title': 'چیٹ بیک گراؤنڈ',
    'settings.chatBackground.sub': 'چیٹ وال پیپر تبدیل کریں',
    'settings.appearance.title': 'ظاہری شکل',
    'settings.appearance.sub': 'تھیم، موشن اور آوازیں',
    'settings.language.title': 'زبان',
    'settings.language.sub': 'ایپ کی زبان اور دائیں سے بائیں لے آؤٹ',
    'settings.chatSettings.title': 'چیٹ کی ترتیبات',
    'settings.chatSettings.sub': 'انٹر سے بھیجیں اور میڈیا پیش نظارہ',
    'settings.notifications.title': 'اطلاعات',
    'settings.notifications.sub': 'پش الرٹس اور پیغام کی اطلاعات',
    'settings.friendsRequests.title': 'دوست اور درخواستیں',
    'settings.friendsRequests.sub': 'دوستی کی درخواستوں کے اختیارات',
    'settings.groups.title': 'گروپس اور کمیونٹیز',
    'settings.groups.sub': 'کمیونٹی کی ترتیبات',
    'settings.videoQuality.title': 'ویڈیو کال معیار',
    'settings.videoQuality.sub': '2K، 4K اور 6K کیمرہ ریزولوشن',
    'settings.streamingQuality.title': 'اسٹریمنگ معیار',
    'settings.streamingQuality.sub': 'اسکرین شیئرنگ کا معیار',
    'settings.callHistory.title': 'کال ہسٹری',
    'settings.callHistory.sub': 'حالیہ وائس اور ویڈیو کالز',
    'settings.helpCenter.title': 'ہیلپ سینٹر',
    'settings.helpCenter.sub': 'سوالات اور رہنمائی',
    'settings.about.title': 'FLICK CHAT کے بارے میں',
    'settings.about.sub': 'ایپ ورژن اور تفصیلات',
    'settings.ownerPanel.title': 'اونر پینل',
    'settings.ownerPanel.sub': 'پلیٹ فارم کنٹرولز',
    'settings.switchAccount.title': 'اکاؤنٹ تبدیل کریں',
    'settings.switchAccount.sub': 'دوسرے محفوظ اکاؤنٹ میں سائن ان کریں',
    'settings.logout.title': 'لاگ آؤٹ',
    'settings.logout.sub': 'اس ڈیوائس سے سائن آؤٹ کریں',
    'appearance.themeSection': 'تھیم',
    'appearance.subtitle': 'اپنی پسند کی تھیم اور بصری آرام منتخب کریں',
    'appearance.darkTitle': 'ڈارک موڈ',
    'appearance.darkDesc': 'آنکھوں کے لیے آرام دہ سیاہ انٹرفیس۔',
    'appearance.lightTitle': 'لائٹ موڈ',
    'appearance.lightDesc': 'صاف اور روشن انٹرفیس۔',
    'appearance.savedNotice': '{theme} لاگو کر دیا گیا۔',
    'appearance.reducedMotion': 'کم حرکت',
    'appearance.reducedMotionSub': 'اینیمیشنز کم کریں',
    'appearance.soundEffects': 'ساؤنڈ ایفیکٹس',
    'appearance.soundEffectsSub': 'اطلاعات کی آوازیں چلائیں',
    'language.subtitle': 'ایپ کی زبان منتخب کریں',
    'language.currentLabel': 'موجودہ زبان',
    'language.allLanguages': 'تمام زبانیں',
    'language.searchPlaceholder': 'زبان تلاش کریں...',
    'language.noResults': '"{query}" سے کوئی زبان نہیں ملی۔',
    'language.savedNotice': 'زبان {language} پر تبدیل کر دی گئی۔',
    'language.rtlBadge': 'RTL',
    'language.ltrBadge': 'LTR',
  },
  ar: {
    'nav.home': 'الرئيسية',
    'nav.notifications': 'الإشعارات',
    'nav.profile': 'الملف الشخصي',
    'nav.primaryNavigation': 'التنقل الرئيسي',
    'common.active': 'نشط',
    'common.back': 'رجوع',
    'common.cancel': 'إلغاء',
    'common.close': 'إغلاق',
    'common.copy': 'نسخ',
    'common.dismiss': 'تجاهل',
    'common.joining': 'جارٍ الانضمام...',
    'common.loading': 'جارٍ التحميل...',
    'common.notAvailable': 'غير متاح',
    'common.notSet': 'غير محدد',
    'common.offline': 'غير متصل — ستتم المزامنة عند الاتصال',
    'common.open': 'فتح',
    'common.restoreDefault': 'استعادة الافتراضي',
    'common.retry': 'إعادة المحاولة',
    'common.save': 'حفظ',
    'common.search': 'بحث',
    'common.selected': 'محدد',
    'home.friends': 'الأصدقاء',
    'home.chats': 'المحادثات',
    'home.groups': 'المجموعات',
    'home.addFriend': 'إضافة صديق',
    'home.createGroup': 'إنشاء مجموعة',
    'home.join': 'انضمام',
    'home.message': 'رسالة',
    'home.openCoinCenter': 'فتح مركز العملات',
    'home.openProfile': 'فتح الملف الشخصي',
    'home.notificationShortcut': 'الإشعارات',
    'home.searchFriendsPlaceholder': 'ابحث عن الأصدقاء بالاسم أو @المستخدم...',
    'home.searchChatsPlaceholder': 'ابحث في الرسائل المباشرة...',
    'home.searchGroupsPlaceholder': 'ابحث في المجموعات والمجتمعات...',
    'home.foundCount': 'تم العثور على {count}',
    'home.noUsersFound': 'لم يتم العثور على مستخدمين',
    'home.noFriendsMatch': 'لا يوجد أصدقاء يطابقون "{query}".',
    'home.noFriendsTitle': 'لا يوجد أصدقاء بعد',
    'home.noFriendsBody': 'أضف لاعبين لبدء المحادثات وبناء السلاسل.',
    'home.directMessages': 'الرسائل المباشرة ({count})',
    'home.noDmsTitle': 'لا توجد رسائل بعد',
    'home.noDmsBody': 'ابدأ محادثة مع أي صديق من قائمة الأصدقاء.',
    'home.gifLabel': 'أرسل GIF',
    'home.stickerLabel': 'أرسل ملصقاً',
    'home.noMessagesYet': 'لا توجد رسائل بعد',
    'home.memberOne': 'عضو واحد ({count})',
    'home.memberOther': '{count} أعضاء',
    'home.onlineCount': '{count} متصل',
    'notif.title': 'الإشعارات',
    'notif.subtitle': 'الرسائل وطلبات الصداقة والهدايا',
    'notif.markAllRead': 'تحديد الكل كمقروء',
    'notif.markAsRead': 'تحديد كمقروء',
    'notif.clear': 'مسح',
    'notif.preferences': 'التفضيلات',
    'notif.all': 'الكل',
    'notif.messages': 'الرسائل',
    'notif.friendRequests': 'طلبات الصداقة',
    'notif.groupInvitations': 'دعوات المجموعات',
    'notif.mentions': 'الإشارات',
    'notif.system': 'النظام',
    'notif.accept': 'قبول',
    'notif.reject': 'رفض',
    'notif.openGift': 'فتح الهدية',
    'profile.shop': 'المتجر',
    'shop.title': 'متجر FLICK CHAT',
    'coins.title': 'مركز العملات',
    'coins.dailyTasks': 'المهام اليومية',
    'settings.title': 'الإعدادات',
    'settings.section.account': 'الحساب',
    'settings.section.personalization': 'التخصيص',
    'settings.section.messaging': 'المراسلة',
    'settings.section.calling': 'المكالمات والبث',
    'settings.section.support': 'الدعم',
    'settings.section.session': 'الجلسة',
    'settings.accountInfo.title': 'معلومات الحساب',
    'settings.securityPrivacy.title': 'الأمان والخصوصية',
    'settings.activeSessions.title': 'الجلسات النشطة',
    'settings.appLogo.title': 'شعار التطبيق',
    'settings.chatBackground.title': 'خلفية الدردشة',
    'settings.appearance.title': 'المظهر',
    'settings.language.title': 'اللغة',
    'settings.chatSettings.title': 'إعدادات الدردشة',
    'settings.notifications.title': 'الإشعارات',
    'settings.friendsRequests.title': 'الأصدقاء والطلبات',
    'settings.groups.title': 'المجموعات',
    'settings.videoQuality.title': 'جودة مكالمات الفيديو',
    'settings.streamingQuality.title': 'جودة البث',
    'settings.callHistory.title': 'سجل المكالمات',
    'settings.helpCenter.title': 'مركز المساعدة',
    'settings.about.title': 'حول FLICK CHAT',
    'settings.logout.title': 'تسجيل الخروج',
    'appearance.themeSection': 'السمة',
    'appearance.darkTitle': 'المظهر الداكن',
    'appearance.darkDesc': 'واجهة داكنة مريحة للعين.',
    'appearance.lightTitle': 'المظهر الفاتح',
    'appearance.lightDesc': 'واجهة مشرقة وواضحة.',
    'appearance.savedNotice': 'تم تطبيق {theme}.',
    'language.subtitle': 'اختر لغة واجهة التطبيق',
    'language.currentLabel': 'اللغة الحالية',
    'language.allLanguages': 'جميع اللغات',
    'language.searchPlaceholder': 'ابحث عن لغة...',
    'language.savedNotice': 'تم تغيير اللغة إلى {language}.',
    'language.rtlBadge': 'RTL',
    'language.ltrBadge': 'LTR',
  },
  hi: {
    'nav.home': 'होम',
    'nav.notifications': 'सूचनाएं',
    'nav.profile': 'प्रोफ़ाइल',
    'common.back': 'वापस',
    'common.cancel': 'रद्द करें',
    'common.close': 'बंद करें',
    'common.save': 'सहेजें',
    'common.search': 'खोजें',
    'common.selected': 'चयनित',
    'home.friends': 'दोस्त',
    'home.chats': 'चैट्स',
    'home.groups': 'ग्रुप्स',
    'home.addFriend': 'दोस्त जोड़ें',
    'home.createGroup': 'ग्रुप बनाएं',
    'home.join': 'जुड़ें',
    'home.message': 'संदेश',
    'notif.title': 'सूचनाएं',
    'profile.shop': 'शॉप',
    'shop.title': 'FLICK CHAT शॉप',
    'coins.title': 'कॉइन सेंटर',
    'coins.dailyTasks': 'दैनिक कार्य',
    'settings.title': 'सेटिंग्स',
    'settings.appearance.title': 'दिखावट',
    'settings.language.title': 'भाषा',
    'language.allLanguages': 'सभी भाषाएं',
    'language.currentLabel': 'वर्तमान भाषा',
  },
  es: {
    'nav.home': 'Inicio',
    'nav.notifications': 'Notificaciones',
    'nav.profile': 'Perfil',
    'common.back': 'Atrás',
    'common.cancel': 'Cancelar',
    'common.close': 'Cerrar',
    'common.save': 'Guardar',
    'common.search': 'Buscar',
    'common.selected': 'Seleccionado',
    'home.friends': 'Amigos',
    'home.chats': 'Chats',
    'home.groups': 'Grupos',
    'home.addFriend': 'Añadir amigo',
    'home.createGroup': 'Crear grupo',
    'home.join': 'Unirse',
    'home.message': 'Mensaje',
    'notif.title': 'Notificaciones',
    'profile.shop': 'Tienda',
    'shop.title': 'Tienda FLICK CHAT',
    'coins.title': 'Centro de Monedas',
    'coins.dailyTasks': 'Tareas diarias',
    'settings.title': 'Configuración',
    'settings.appearance.title': 'Apariencia',
    'settings.language.title': 'Idioma',
    'appearance.darkTitle': 'Modo Oscuro',
    'appearance.lightTitle': 'Modo Claro',
    'language.allLanguages': 'Todos los idiomas',
    'language.currentLabel': 'Idioma actual',
  },
  fr: {
    'nav.home': 'Accueil',
    'nav.notifications': 'Notifications',
    'nav.profile': 'Profil',
    'common.back': 'Retour',
    'common.cancel': 'Annuler',
    'common.close': 'Fermer',
    'common.save': 'Enregistrer',
    'common.search': 'Rechercher',
    'common.selected': 'Sélectionné',
    'home.friends': 'Amis',
    'home.chats': 'Discussions',
    'home.groups': 'Groupes',
    'notif.title': 'Notifications',
    'profile.shop': 'Boutique',
    'coins.title': 'Centre de Pièces',
    'settings.title': 'Paramètres',
    'settings.appearance.title': 'Apparence',
    'settings.language.title': 'Langue',
    'language.allLanguages': 'Toutes les langues',
    'language.currentLabel': 'Langue actuelle',
  },
  de: {
    'nav.home': 'Start',
    'nav.notifications': 'Mitteilungen',
    'nav.profile': 'Profil',
    'common.back': 'Zurück',
    'common.cancel': 'Abbrechen',
    'common.close': 'Schließen',
    'common.save': 'Speichern',
    'common.search': 'Suchen',
    'common.selected': 'Ausgewählt',
    'home.friends': 'Freunde',
    'home.chats': 'Chats',
    'home.groups': 'Gruppen',
    'notif.title': 'Mitteilungen',
    'profile.shop': 'Shop',
    'coins.title': 'Münzzentrum',
    'settings.title': 'Einstellungen',
    'settings.appearance.title': 'Erscheinungsbild',
    'settings.language.title': 'Sprache',
    'language.allLanguages': 'Alle Sprachen',
    'language.currentLabel': 'Aktuelle Sprache',
  },
  pt: {
    'nav.home': 'Início',
    'nav.notifications': 'Notificações',
    'nav.profile': 'Perfil',
    'common.back': 'Voltar',
    'common.cancel': 'Cancelar',
    'common.close': 'Fechar',
    'common.save': 'Salvar',
    'common.search': 'Pesquisar',
    'common.selected': 'Selecionado',
    'home.friends': 'Amigos',
    'home.chats': 'Conversas',
    'home.groups': 'Grupos',
    'notif.title': 'Notificações',
    'profile.shop': 'Loja',
    'coins.title': 'Central de Moedas',
    'settings.title': 'Configurações',
    'settings.appearance.title': 'Aparência',
    'settings.language.title': 'Idioma',
    'language.allLanguages': 'Todos os idiomas',
    'language.currentLabel': 'Idioma atual',
  },
  tr: {
    'nav.home': 'Ana Sayfa',
    'nav.notifications': 'Bildirimler',
    'nav.profile': 'Profil',
    'common.back': 'Geri',
    'common.cancel': 'İptal',
    'common.close': 'Kapat',
    'common.save': 'Kaydet',
    'common.search': 'Ara',
    'common.selected': 'Seçildi',
    'home.friends': 'Arkadaşlar',
    'home.chats': 'Sohbetler',
    'home.groups': 'Gruplar',
    'notif.title': 'Bildirimler',
    'profile.shop': 'Mağaza',
    'coins.title': 'Jeton Merkezi',
    'settings.title': 'Ayarlar',
    'settings.appearance.title': 'Görünüm',
    'settings.language.title': 'Dil',
    'language.allLanguages': 'Tüm Diller',
    'language.currentLabel': 'Mevcut Dil',
  },
  id: {
    'nav.home': 'Beranda',
    'nav.notifications': 'Notifikasi',
    'nav.profile': 'Profil',
    'common.back': 'Kembali',
    'common.cancel': 'Batal',
    'common.close': 'Tutup',
    'common.save': 'Simpan',
    'common.search': 'Cari',
    'common.selected': 'Dipilih',
    'home.friends': 'Teman',
    'home.chats': 'Obrolan',
    'home.groups': 'Grup',
    'notif.title': 'Notifikasi',
    'profile.shop': 'Toko',
    'coins.title': 'Pusat Koin',
    'settings.title': 'Pengaturan',
    'settings.appearance.title': 'Tampilan',
    'settings.language.title': 'Bahasa',
    'language.allLanguages': 'Semua Bahasa',
    'language.currentLabel': 'Bahasa Saat Ini',
  },
  zh: {
    'nav.home': '首页',
    'nav.notifications': '通知',
    'nav.profile': '个人资料',
    'common.back': '返回',
    'common.cancel': '取消',
    'common.close': '关闭',
    'common.save': '保存',
    'common.search': '搜索',
    'common.selected': '已选择',
    'home.friends': '好友',
    'home.chats': '聊天',
    'home.groups': '群组',
    'notif.title': '通知',
    'profile.shop': '商店',
    'coins.title': '金币中心',
    'settings.title': '设置',
    'settings.appearance.title': '外观',
    'settings.language.title': '语言',
    'language.allLanguages': '所有语言',
    'language.currentLabel': '当前语言',
  },
  ja: {
    'nav.home': 'ホーム',
    'nav.notifications': '通知',
    'nav.profile': 'プロフィール',
    'common.back': '戻る',
    'common.cancel': 'キャンセル',
    'common.close': '閉じる',
    'common.save': '保存',
    'common.search': '検索',
    'common.selected': '選択済み',
    'home.friends': 'フレンド',
    'home.chats': 'チャット',
    'home.groups': 'グループ',
    'notif.title': '通知',
    'profile.shop': 'ショップ',
    'coins.title': 'コインセンター',
    'settings.title': '設定',
    'settings.appearance.title': '外観',
    'settings.language.title': '言語',
    'language.allLanguages': 'すべての言語',
    'language.currentLabel': '現在の言語',
  },
};

function interpolate(template: string, params?: TranslationParams): string {
  if (!params) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_match, token: string) => {
    const value = params[token];
    return value === undefined || value === null ? '' : String(value);
  });
}

function humanizeMissingKey(key: string): string {
  const leaf = key.split('.').pop() || key;
  const spaced = leaf
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim();
  if (!spaced) return 'Item';
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function translate(key: string, lang = 'en', params?: TranslationParams): string {
  const meta = getLanguageMeta(lang);
  const dict = EXTRA_DICTS[meta.code];
  const raw = dict?.[key] ?? EN_DICT[key] ?? humanizeMissingKey(key);
  return interpolate(raw, params);
}

export function formatLocalizedNumber(
  value: number,
  lang = 'en',
  options?: Intl.NumberFormatOptions
): string {
  const meta = getLanguageMeta(lang);
  try {
    return new Intl.NumberFormat(meta.code, options).format(value);
  } catch {
    return String(value);
  }
}

export function formatLocalizedDate(
  value: string | number | Date | null | undefined,
  lang = 'en',
  options: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'short', day: 'numeric' }
): string {
  if (value === null || value === undefined || value === '') return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const meta = getLanguageMeta(lang);
  try {
    return new Intl.DateTimeFormat(meta.code, options).format(date);
  } catch {
    return date.toLocaleDateString();
  }
}

export function pluralize(
  count: number,
  oneKey: string,
  otherKey: string,
  lang = 'en'
): string {
  const meta = getLanguageMeta(lang);
  let rule: Intl.LDMLPluralRule = count === 1 ? 'one' : 'other';
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.PluralRules === 'function') {
      rule = new Intl.PluralRules(meta.code).select(count);
    }
  } catch {
    rule = count === 1 ? 'one' : 'other';
  }
  const key = rule === 'one' ? oneKey : otherKey;
  return translate(key, meta.code, { count: formatLocalizedNumber(count, meta.code) });
}

export interface I18nContextValue {
  lang: string;
  dir: 'ltr' | 'rtl';
  isRtl: boolean;
  setAppLanguage: (code: string, userId?: string | null) => void;
  t: (key: string, params?: TranslationParams) => string;
  formatDate: (
    value: string | number | Date | null | undefined,
    options?: Intl.DateTimeFormatOptions
  ) => string;
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
  pluralize: (count: number, oneKey: string, otherKey: string) => string;
}

const DEFAULT_CONTEXT: I18nContextValue = {
  lang: 'en',
  dir: 'ltr',
  isRtl: false,
  setAppLanguage: (code, userId) => persistLanguage(code, userId),
  t: (key, params) => translate(key, 'en', params),
  formatDate: (value, options) => formatLocalizedDate(value, 'en', options),
  formatNumber: (value, options) => formatLocalizedNumber(value, 'en', options),
  pluralize: (count, oneKey, otherKey) => pluralize(count, oneKey, otherKey, 'en'),
};

const I18nContext = createContext<I18nContextValue>(DEFAULT_CONTEXT);

export const I18nProvider: React.FC<{
  children: React.ReactNode;
  initialLanguage?: string;
  userId?: string | null;
}> = ({ children, initialLanguage, userId }) => {
  const [lang, setLang] = useState<string>(() => {
    const resolved = initialLanguage || getLanguage(userId);
    return getLanguageMeta(resolved).code;
  });

  useEffect(() => {
    applyDocumentLanguage(lang);
  }, [lang]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleLanguageChange = (ev: Event) => {
      const detail = (ev as CustomEvent<string>).detail;
      const next = getLanguageMeta(detail || getLanguage(userId)).code;
      setLang(next);
    };
    window.addEventListener(APP_EVENTS.languageChange, handleLanguageChange);
    return () => window.removeEventListener(APP_EVENTS.languageChange, handleLanguageChange);
  }, [userId]);

  const setAppLanguage = useCallback(
    (code: string, targetUserId?: string | null) => {
      const next = getLanguageMeta(code).code;
      persistLanguage(next, targetUserId ?? userId);
      setLang(next);
    },
    [userId]
  );

  const value = useMemo<I18nContextValue>(() => {
    const meta = getLanguageMeta(lang);
    return {
      lang: meta.code,
      dir: meta.dir,
      isRtl: isRtlLanguage(meta.code),
      setAppLanguage,
      t: (key, params) => translate(key, meta.code, params),
      formatDate: (val, options) => formatLocalizedDate(val, meta.code, options),
      formatNumber: (val, options) => formatLocalizedNumber(val, meta.code, options),
      pluralize: (count, oneKey, otherKey) => pluralize(count, oneKey, otherKey, meta.code),
    };
  }, [lang, setAppLanguage]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
