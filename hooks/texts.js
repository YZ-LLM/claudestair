// The plugin's own fixed phrases. The classifier writes the reasons in any language.
const EN = {
  asked: 'you asked for this model',
  pinned: 'you pinned this model',
  confirmed: 'setting confirmed',
  sessionEffort: 'session effort',
  failed: 'Could not choose, using the session model',
  answeredBy: 'Answered by',
  setting: 'Setting',
  thisChat: x => `${x} in this chat`,
  allChats: x => `${x} in all chats`,
  off: 'routing is off',
  on: 'routing is on',
  always: x => `always ${x}`,
  lowest: x => `lowest model is ${x}`,
  highest: x => `highest model is ${x}`,
  excluded: x => `not used: ${x}`,
  untilNewer: x => `${x} (a newer one may come)`,
  allAllowed: 'all models may be used',
  status: ({ off, steps, pinned, last }) => `claudestair is ${off ? 'off' : 'on'}. Models: ${steps || 'unknown'}.${pinned ? ` Pinned model: ${pinned}.` : ''} Last choice: ${last ?? 'none'}`,
}

const TR = {
  asked: 'bu modeli sen istedin',
  pinned: 'bu modeli sabitledin',
  confirmed: 'ayar onaylandı',
  sessionEffort: 'oturumun eforu',
  failed: 'Seçim yapılamadı, oturumun modeli kullanılıyor',
  answeredBy: 'Cevaplayan',
  setting: 'Ayar',
  thisChat: x => `bu sohbette ${x}`,
  allChats: x => `tüm sohbetlerde ${x}`,
  off: 'yönlendirme kapalı',
  on: 'yönlendirme açık',
  always: x => `her zaman ${x}`,
  lowest: x => `en düşük model ${x}`,
  highest: x => `en yüksek model ${x}`,
  excluded: x => `kullanılmayanlar: ${x}`,
  untilNewer: x => `${x} (daha yenisi gelebilir)`,
  allAllowed: 'tüm modeller kullanılabilir',
  status: ({ off, steps, pinned, last }) => `claudestair ${off ? 'kapalı' : 'açık'}. Modeller: ${steps || 'bilinmiyor'}.${pinned ? ` Sabit model: ${pinned}.` : ''} Son seçim: ${last ?? 'yok'}`,
}

export const textsFor = language => (/^(?:turkish|türkçe)$/i.test(language ?? '') ? TR : EN)
