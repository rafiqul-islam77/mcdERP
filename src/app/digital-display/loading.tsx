import { AppLogo } from '@/components/common/AppLogo'

export default function DigitalDisplayLoading() {
  return (
    <div className="h-screen w-screen bg-[#050b18] text-white flex flex-col items-center justify-center gap-6 select-none">
      <AppLogo context="loading" />
      <div className="text-center space-y-2">
        <h1 className="text-2xl font-black tracking-wider uppercase text-white">
          GMS COMPOSITE KNITTING IND. LTD.
        </h1>
        <p className="text-sm font-bold tracking-widest uppercase text-blue-300">
          MATERIAL CONTROL DEPARTMENT — INITIALIZING DIGITAL DISPLAY BOARD...
        </p>
      </div>
      <div className="w-64 h-1.5 rounded-full bg-slate-800 overflow-hidden">
        <div className="h-full w-1/2 bg-gradient-to-r from-blue-500 via-cyan-400 to-emerald-400 animate-pulse" />
      </div>
    </div>
  )
}
