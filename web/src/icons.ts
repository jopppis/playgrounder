// The app's icons: Phosphor's regular weight (https://phosphoricons.com), each a single path
// on a 256-unit grid. The SVG files come from @phosphor-icons/core, and the build keeps only
// their paths. An icon that can be filled, such as a chosen star or the pin that places a
// playground, also has the path of Phosphor's fill weight, which src/icon.tsx draws below the
// outline.

import checkCircleFillSvg from '@phosphor-icons/core/fill/check-circle-fill.svg?raw';
import checkFatFillSvg from '@phosphor-icons/core/fill/check-fat-fill.svg?raw';
import mapPinFillSvg from '@phosphor-icons/core/fill/map-pin-fill.svg?raw';
import starFillSvg from '@phosphor-icons/core/fill/star-fill.svg?raw';
import arrowLeftSvg from '@phosphor-icons/core/regular/arrow-left.svg?raw';
import arrowSquareOutSvg from '@phosphor-icons/core/regular/arrow-square-out.svg?raw';
import arrowsOutCardinalSvg from '@phosphor-icons/core/regular/arrows-out-cardinal.svg?raw';
import calendarPlusSvg from '@phosphor-icons/core/regular/calendar-plus.svg?raw';
import caretDownSvg from '@phosphor-icons/core/regular/caret-down.svg?raw';
import caretLeftSvg from '@phosphor-icons/core/regular/caret-left.svg?raw';
import caretRightSvg from '@phosphor-icons/core/regular/caret-right.svg?raw';
import caretUpSvg from '@phosphor-icons/core/regular/caret-up.svg?raw';
import chartBarSvg from '@phosphor-icons/core/regular/chart-bar.svg?raw';
import checkSvg from '@phosphor-icons/core/regular/check.svg?raw';
import compassSvg from '@phosphor-icons/core/regular/compass.svg?raw';
import databaseSvg from '@phosphor-icons/core/regular/database.svg?raw';
import downloadSimpleSvg from '@phosphor-icons/core/regular/download-simple.svg?raw';
import funnelXSvg from '@phosphor-icons/core/regular/funnel-x.svg?raw';
import infoSvg from '@phosphor-icons/core/regular/info.svg?raw';
import listSvg from '@phosphor-icons/core/regular/list.svg?raw';
import magnifyingGlassSvg from '@phosphor-icons/core/regular/magnifying-glass.svg?raw';
import mapPinSvg from '@phosphor-icons/core/regular/map-pin.svg?raw';
import mapPinLineSvg from '@phosphor-icons/core/regular/map-pin-line.svg?raw';
import mapPinPlusSvg from '@phosphor-icons/core/regular/map-pin-plus.svg?raw';
import pencilSimpleSvg from '@phosphor-icons/core/regular/pencil-simple.svg?raw';
import scalesSvg from '@phosphor-icons/core/regular/scales.svg?raw';
import shapesSvg from '@phosphor-icons/core/regular/shapes.svg?raw';
import shieldCheckSvg from '@phosphor-icons/core/regular/shield-check.svg?raw';
import slidersHorizontalSvg from '@phosphor-icons/core/regular/sliders-horizontal.svg?raw';
import stackSvg from '@phosphor-icons/core/regular/stack.svg?raw';
import starSvg from '@phosphor-icons/core/regular/star.svg?raw';
import translateSvg from '@phosphor-icons/core/regular/translate.svg?raw';
import trashSvg from '@phosphor-icons/core/regular/trash.svg?raw';
import uploadSimpleSvg from '@phosphor-icons/core/regular/upload-simple.svg?raw';
import xSvg from '@phosphor-icons/core/regular/x.svg?raw';

/** An icon's outline, and for some its filled shape. */
export interface IconShape {
  d: string;
  fill?: string;
}

/** The path of an SVG file of Phosphor's, which has just one. */
function path(svg: string): string {
  return /\sd="([^"]+)"/.exec(svg)?.[1] ?? '';
}

export const ArrowLeft: IconShape = { d: path(arrowLeftSvg) };
export const ArrowSquareOut: IconShape = { d: path(arrowSquareOutSvg) };
export const ArrowsOutCardinal: IconShape = { d: path(arrowsOutCardinalSvg) };
export const CalendarPlus: IconShape = { d: path(calendarPlusSvg) };
export const CaretDown: IconShape = { d: path(caretDownSvg) };
export const CaretLeft: IconShape = { d: path(caretLeftSvg) };
export const CaretRight: IconShape = { d: path(caretRightSvg) };
export const CaretUp: IconShape = { d: path(caretUpSvg) };
export const ChartBar: IconShape = { d: path(chartBarSvg) };
export const Check: IconShape = { d: path(checkSvg) };
/** A heavy check: Phosphor's fill weight, on a visited playground's marker (src/map/markers.ts). */
export const CheckFatFill: IconShape = { d: path(checkFatFillSvg) };
/** A check cut out of a filled disc: Phosphor's fill weight, for a visited playground. */
export const CheckCircleFill: IconShape = { d: path(checkCircleFillSvg) };
export const Compass: IconShape = { d: path(compassSvg) };
export const Database: IconShape = { d: path(databaseSvg) };
export const DownloadSimple: IconShape = { d: path(downloadSimpleSvg) };
export const FunnelX: IconShape = { d: path(funnelXSvg) };
export const Info: IconShape = { d: path(infoSvg) };
export const List: IconShape = { d: path(listSvg) };
export const MagnifyingGlass: IconShape = { d: path(magnifyingGlassSvg) };
export const MapPin: IconShape = { d: path(mapPinSvg), fill: path(mapPinFillSvg) };
export const MapPinLine: IconShape = { d: path(mapPinLineSvg) };
export const MapPinPlus: IconShape = { d: path(mapPinPlusSvg) };
export const PencilSimple: IconShape = { d: path(pencilSimpleSvg) };
export const Scales: IconShape = { d: path(scalesSvg) };
export const Shapes: IconShape = { d: path(shapesSvg) };
export const ShieldCheck: IconShape = { d: path(shieldCheckSvg) };
export const SlidersHorizontal: IconShape = { d: path(slidersHorizontalSvg) };
export const Stack: IconShape = { d: path(stackSvg) };
export const Star: IconShape = { d: path(starSvg), fill: path(starFillSvg) };
export const Translate: IconShape = { d: path(translateSvg) };
export const Trash: IconShape = { d: path(trashSvg) };
export const UploadSimple: IconShape = { d: path(uploadSimpleSvg) };
export const X: IconShape = { d: path(xSvg) };
