import { FileCode2, FileSpreadsheet, FileText, Image, Presentation } from 'lucide-react';
import type { AttachedDocument } from '../lib/documents';

export function renderCategoryIcon(category: AttachedDocument['category'], className = 'h-4 w-4') {
  switch (category) {
    case 'spreadsheet':
      return <FileSpreadsheet className={className} aria-hidden="true" />;
    case 'presentation':
      return <Presentation className={className} aria-hidden="true" />;
    case 'code':
      return <FileCode2 className={className} aria-hidden="true" />;
    case 'image':
      return <Image className={className} aria-hidden="true" />;
    default:
      return <FileText className={className} aria-hidden="true" />;
  }
}
