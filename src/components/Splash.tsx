import { LogoMark } from './Logo'

/**
 * Açılış ekranı — index.html'deki ile birebir aynı. Uygulama kodu inince
 * React onu siler; oturum kontrolü sürerken bu gösterilir ki ekran
 * logo → boş → uygulama diye zıplamasın.
 */
export function Splash() {
  return (
    <div className="fixed inset-0 grid place-items-center bg-[#ffffff]">
      <div className="text-center">
        <LogoMark className="mx-auto block h-[150px] w-[150px]" />
        <div className="mt-5 font-display text-[17px] font-normal leading-tight tracking-[.42em] text-[#650019]">MOLA KAHVESİ</div>
      </div>
    </div>
  )
}
