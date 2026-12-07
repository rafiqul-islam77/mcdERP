import { AppLogo } from '@/components/common/AppLogo'

export default function DigitalDisplayLoading() {
  return (
    <div className="h-screen w-screen bg-[#F6F8FC] text-[#17243B] flex flex-col items-center justify-center gap-6 select-none">
      <div className="p-3 rounded-[20px] bg-white border border-[#E2E8F0] shadow-[0_8px_28px_rgba(37,99,235,0.12)]">
        <AppLogo context="loading" />
      </div>
      <div className="text-center space-y-2">
        <h1 className="text-2xl font-black tracking-wider uppercase text-[#17243B]">
          GMS COMPOSITE KNITTING IND. LTD.
        </h1>
        <p className="text-sm font-bold tracking-widest uppercase text-[#2563EB]">
          MATERIAL CONTROL DEPARTMENT — INITIALIZING DIGITAL DISPLAY BOARD...
        </p>
      </div>
      <div className="w-72 h-2 rounded-full bg-[#E2E8F0] overflow-hidden">
        <div className="h-full w-1/2 bg-gradient-to-r from-[#2563EB] via-[#8B5CF6] to-[#10B981] animate-pulse" />
      </div>
    </div>
  )
}
