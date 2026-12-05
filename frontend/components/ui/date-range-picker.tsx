"use client"

import * as React from "react"
import { CalendarIcon } from "lucide-react"
import { format } from "date-fns"
import { DateRange } from "react-day-picker"
import { useTranslation } from "react-i18next"
import { ru, enUS, type Locale } from "date-fns/locale"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"

interface DatePickerWithRangeProps {
  className?: string
  date: DateRange | undefined
  setDate: (date: DateRange | undefined) => void
  disabled?: (date: Date) => boolean
  align?: "start" | "center" | "end"
}

const localeMap: Record<string, Locale> = {
  ru: ru,
  en: enUS,
}

export function DatePickerWithRange({
  className,
  date,
  setDate,
  disabled,
  align = "start",
}: DatePickerWithRangeProps) {
  const { i18n, t } = useTranslation()
  const locale = localeMap[i18n.language] || enUS

  return (
    <div className={cn("grid gap-2", className)}>
      <Popover>
        <PopoverTrigger asChild>
          <Button
            id="date"
            variant={"outline"}
            className={cn(
              "w-full justify-start bg-card text-left text-[13.5px] font-semibold tabular-nums",
              !date && "text-muted-foreground"
            )}
          >
            <CalendarIcon className="mr-2 h-4 w-4 text-muted-foreground" />
            {date?.from ? (
              date.to ? (
                <>
                  {format(date.from, "dd.MM.yyyy", { locale })} -{" "}
                  {format(date.to, "dd.MM.yyyy", { locale })}
                </>
              ) : (
                format(date.from, "dd.MM.yyyy", { locale })
              )
            ) : (
              <span>{t("common.pick_date")}</span>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align={align}>
          <Calendar
            initialFocus
            mode="range"
            defaultMonth={date?.from}
            selected={date}
            onSelect={setDate}
            numberOfMonths={1}
            disabled={disabled}
          />
        </PopoverContent>
      </Popover>
    </div>
  )
}
