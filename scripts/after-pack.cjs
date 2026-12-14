// macOS: программа не подписана сертификатом Apple, но на Mac с M1/M2/M3
// неподписанный код не запускается вовсе. Подписываем «ad-hoc» — это бесплатно
// и достаточно, чтобы программа открылась (правой кнопкой → «Открыть»).
const { execFileSync } = require('node:child_process');
const path = require('node:path');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return;
  // собираем универсальную версию: подписываем только итоговую, не промежуточные x64/arm64
  if (context.arch !== 4 /* Arch.universal */) return;
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
};
