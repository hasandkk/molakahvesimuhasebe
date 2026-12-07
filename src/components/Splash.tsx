/**
 * Açılış ekranı — index.html'deki ile birebir aynı. Uygulama kodu inince
 * React onu siler; oturum kontrolü sürerken bu gösterilir ki ekran
 * logo → boş → uygulama diye zıplamasın.
 */
export function Splash() {
  return (
    <div className="fixed inset-0 grid place-items-center bg-[#6c1a30]">
      <div className="text-center">
        <img
          src="/logo-v2-256.webp"
          width={200}
          height={200}
          alt=""
          className="mx-auto block"
          // Görselin zemin dokusu düz bordoyla tam birleşmiyor; kenarlar eritiliyor
          style={{
            WebkitMaskImage: 'radial-gradient(circle,#000 58%,transparent 71%)',
            maskImage: 'radial-gradient(circle,#000 58%,transparent 71%)',
          }}
        />
        <div className="mt-1 font-display text-[22px] font-semibold leading-tight tracking-[.03em] text-[#e8cf95]">
          Mola Kahvesi
        </div>
      </div>
    </div>
  )
}
