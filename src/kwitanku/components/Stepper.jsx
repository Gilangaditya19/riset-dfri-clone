import React from 'react';
import { UploadCloud, FileCheck, Cog, Download } from 'lucide-react';

const steps = [
  { id: 1, label: 'Upload File', icon: UploadCloud },
  { id: 2, label: 'Validasi', icon: FileCheck },
  { id: 3, label: 'Proses Data', icon: Cog },
  { id: 4, label: 'Unduh Excel', icon: Download },
];

export function Stepper({ currentStep = 1, onStepClick }) {
  return (
    <div className="w-full max-w-4xl mx-auto mb-5 rounded-2xl border border-line bg-surface py-5 sm:py-6 px-5 sm:px-7">
      <div className="relative flex items-center justify-between">
        <div className="absolute left-4 right-4 sm:left-6 sm:right-6 top-4.5 sm:top-5 h-[2px] bg-slate-100 -z-0" />

        <div
          className="absolute left-4 sm:left-6 top-4.5 sm:top-5 h-[2px] bg-gradient-to-r from-rose-700 via-rose-700 to-rose-700 transition-all duration-500 -z-0"
          style={{ width: `${((Math.max(1, currentStep) - 1) / (steps.length - 1)) * 100}%` }}
        />

        {steps.map((step) => {
          const Icon = step.icon;
          const isActive = currentStep === step.id;
          const isCompleted = currentStep > step.id;

          let circleStyle = "bg-surface border border-line text-slate-600 hover:border-line";
          let labelStyle = "text-slate-600 font-medium";

          if (isActive) {
            circleStyle = "bg-rose-600 border-2 border-rose-300 text-white ring-4 ring-rose-100 motion-safe:scale-110 animate-glow-red";
            labelStyle = "text-rose-700 font-bold";
          } else if (isCompleted) {
            circleStyle = "bg-blue-600 border border-blue-400 text-white motion-safe:scale-105";
            labelStyle = "text-blue-700 font-semibold";
          }

          return (
            <div
              key={step.id}
              onClick={() => onStepClick && onStepClick(step.id)}
              className="relative z-10 flex flex-col items-center group cursor-pointer transition-transform duration-300 motion-safe:hover:-translate-y-0.5"
            >
              <div
                className={`w-9 h-9 sm:w-11 sm:h-11 rounded-full flex items-center justify-center transition-all duration-300 ${circleStyle}`}
              >
                <Icon className={`w-3.5 h-3.5 sm:w-4 sm:h-4 transition-transform duration-300 ${isActive ? 'scale-110' : 'motion-safe:group-hover:scale-110'}`} />
              </div>

              <span className={`text-[10px] sm:text-xs mt-1.5 sm:mt-2 transition-colors duration-200 tracking-wide text-center ${labelStyle}`}>
                {step.label}
              </span>

              {isActive && (
                <div className="w-8 sm:w-12 h-[2.5px] sm:h-[3px] bg-rose-500 rounded-full mt-1 sm:mt-1.5 animate-pulse" />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
