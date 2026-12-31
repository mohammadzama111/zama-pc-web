'use strict';
// commands.js - Mohd ki approve ki hui command list. Roman Hindi -> asli command.
// kind: 'pc' = PC par chalti hai (poller se). 'intent' = server side action.
// need: jo cheez chahiye (env var), taaki UI me "credential chahiye" dikhe - chup-chaap fail na ho.

const CATALOG = [
  // SYSTEM
  { id: 'sys-disk',    cat: 'SYSTEM',   phrase: 'kitni jagah bachi hai',        kind: 'pc', pc: 'df -h / /mnt/host 2>/dev/null || df -h', back: 'disk free' },
  { id: 'sys-proc',    cat: 'SYSTEM',   phrase: 'kaunsa process chalu hai',      kind: 'pc', pc: 'ps -eo pid,pcpu,pmem,comm --sort=-pcpu | head -15', back: 'top processes' },
  { id: 'sys-restart', cat: 'SYSTEM',   phrase: 'PC restart karo',               kind: 'pc', pc: 'sudo -n reboot', back: 'reboot', confirm: true, note: 'PC band ho jayega - dobara chalane par hi wapas aayega' },

  // SOFTWARE
  { id: 'sw-install',  cat: 'SOFTWARE', phrase: 'cowsay install karo',           kind: 'pc', pc: 'apt-get install -y cowsay', back: 'install output' },
  { id: 'sw-update',   cat: 'SOFTWARE', phrase: 'ffmpeg update karo',            kind: 'pc', pc: 'apt-get update -qq && apt-get install -y --only-upgrade ffmpeg', back: 'update output' },
  { id: 'sw-list',     cat: 'SOFTWARE', phrase: 'kya kya laga hua hai',          kind: 'pc', pc: 'dpkg-query -W -f="${Package} ${Version}\\n" | wc -l; dpkg-query -W -f="${Package}\\n" | grep -E "^(python3|nodejs|ffmpeg|git|curl|imagemagick|libreoffice-core)$"', back: 'installed count + main packages' },

  // CODING
  { id: 'code-py',     cat: 'CODING',   phrase: 'python script chala do',        kind: 'pc', pc: 'ls -1t *.py 2>/dev/null | head -1', back: 'latest .py (naam ke saath chalao)', note: 'script ka naam likho: /python3 script.py' },
  { id: 'code-lint',   cat: 'CODING',   phrase: 'is code me galti dhoondo',      kind: 'pc', pc: 'python3 -m py_compile *.py 2>&1 | head -20', back: 'compile errors' },
  { id: 'code-build',  cat: 'CODING',   phrase: 'project build karo',            kind: 'pc', pc: 'npm run build 2>&1 | tail -20', back: 'build output' },

  // EDITING
  { id: 'ed-video',    cat: 'EDITING',  phrase: 'video 720p me cut karo',        kind: 'pc', pc: 'ffmpeg -version | head -1', back: 'ffmpeg check', need: 'input file ka naam' },
  { id: 'ed-audio',    cat: 'EDITING',  phrase: 'audio se noise hatao',          kind: 'pc', pc: 'ffmpeg -hide_banner -filters 2>/dev/null | grep -c afftdn', back: 'noise filter available?' },
  { id: 'ed-img',      cat: 'EDITING',  phrase: 'images ka size chhota karo',    kind: 'pc', pc: 'command -v convert || command -v magick || echo "imagemagick nahi"', back: 'imagemagick check' },

  // SECURITY (sirf apne system par)
  { id: 'sec-scan',    cat: 'SECURITY', phrase: 'mera network scan karo',        kind: 'pc', pc: 'ip -4 addr show | grep -oP "inet \\K[0-9.]+/\\d+" | head -3', back: 'apne network ke addresses', ownOnly: true },
  { id: 'sec-pass',    cat: 'SECURITY', phrase: 'password strong hai ya nahi',   kind: 'pc', pc: 'echo -n "$PC_TEST_PASS" | wc -c', back: 'length check (apna password mat bhejo)' },
  { id: 'sec-port',    cat: 'SECURITY', phrase: 'port khola hai kya',            kind: 'pc', pc: 'ss -tulpn 2>/dev/null | head -20 || netstat -tulpn 2>/dev/null | head -20', back: 'listening ports' },

  // LINUX / KALI
  { id: 'kx-nmap',     cat: 'LINUX/KALI', phrase: 'nmap chalao',                 kind: 'pc', pc: 'nmap --version | head -1', back: 'nmap check', ownOnly: true, note: 'sirf apne system/network par. Doosre ke host par scan band hai.' },
  { id: 'kx-disk',     cat: 'LINUX/KALI', phrase: 'disk usage dekho',            kind: 'pc', pc: 'du -sh /usr /var /home 2>/dev/null | sort -h', back: 'biggest folders' },
  { id: 'kx-user',     cat: 'LINUX/KALI', phrase: 'naya user banao',             kind: 'pc', pc: 'id -u; echo "user add karne ke liye naam do: /useradd -m <naam>"', back: 'user check' },

  // KAAM MANAGE
  { id: 'wk-lib',      cat: 'KAAM MANAGE', phrase: 'library ka aaj ka count',    kind: 'intent', act: 'library', back: 'aaj ka upload count', need: 'LIBRARY_STATS_URL' },
  { id: 'wk-deploy',   cat: 'KAAM MANAGE', phrase: 'game ka build deploy karo',  kind: 'intent', act: 'deploy', work: 'street-empire', back: 'deploy result', need: 'DEPLOY_HOOK_STREET_EMPIRE' },
  { id: 'wk-video',    cat: 'KAAM MANAGE', phrase: 'Ahkam ki video lagi?',       kind: 'intent', act: 'video', work: 'ahkam', back: 'aaj ki video', need: 'YouTube fetch (fix ho raha hai)' },
  { id: 'wk-status',   cat: 'KAAM MANAGE', phrase: 'kaunsi site down hai',       kind: 'intent', act: 'allstatus', back: 'har work ka live status' },

  // FILES
  { id: 'fl-big',      cat: 'FILES',    phrase: 'purani files saaf karo',        kind: 'pc', pc: 'find /tmp -maxdepth 2 -type f -mtime +7 2>/dev/null | head -20; echo "--- (delete nahi kiya, sirf dikhaya)"', back: 'purani files ki list', confirm: true },
  { id: 'fl-backup',   cat: 'FILES',    phrase: 'backup lo',                     kind: 'pc', pc: 'tar -czf /mnt/host/backup-$(date +%F).tar.gz -C /mnt/host --exclude=backup-* . 2>/dev/null; ls -lh /mnt/host/backup-*.tar.gz | tail -2', back: 'backup file' },
  { id: 'fl-send',     cat: 'FILES',    phrase: 'ye file bhej do',               kind: 'pc', pc: 'ls -1t /mnt/host 2>/dev/null | head -5', back: 'latest files' },

  // AUTOMATION
  { id: 'au-build',    cat: 'AUTOMATION', phrase: 'har raat 2 baje library build karo', kind: 'pc', pc: 'crontab -l 2>/dev/null | grep -c library || echo 0', back: 'existing cron', note: 'cron add karna agla step hai' },
  { id: 'au-report',   cat: 'AUTOMATION', phrase: 'roz subah report bhejo',       kind: 'pc', pc: 'crontab -l 2>/dev/null | tail -5 || echo "koi cron nahi"', back: 'cron list' },

  // DATA
  { id: 'da-growth',   cat: 'DATA',     phrase: 'kitabein kitni badhi',          kind: 'intent', act: 'library', back: 'library count', need: 'LIBRARY_STATS_URL' },
  { id: 'da-videos',   cat: 'DATA',     phrase: 'is mahine kitne video aaye',    kind: 'intent', act: 'video', work: 'ahkam', back: 'channel videos', need: 'YouTube fetch (fix ho raha hai)' },
  { id: 'da-down',     cat: 'DATA',     phrase: 'kaunsi site down hai',          kind: 'intent', act: 'allstatus', back: 'down sites' }
];

function byId(id) { return CATALOG.find(c => c.id === id) || null; }

module.exports = { CATALOG, byId };
