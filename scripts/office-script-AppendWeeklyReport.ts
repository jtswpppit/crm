function main(workbook: ExcelScript.Workbook, reportJson: string) {
    const people: PersonReport[] = JSON.parse(reportJson);

    for (const person of people) {
        // Find sheet tab for this person — tab must be created manually in Excel first
        const sheet = workbook.getWorksheet(person.personName);
        if (!sheet) continue; // skip if no matching tab

        // Check for duplicate week — skip if date label already exists in column A
        const usedRange = sheet.getUsedRange();
        if (usedRange) {
            const values = usedRange.getColumn(0).getValues() as string[][];
            let alreadyWritten = false;
            for (const row of values) {
                if (row[0] === person.dateLabel) {
                    alreadyWritten = true;
                    break;
                }
            }
            if (alreadyWritten) continue;
        }

        // Find next empty row (2 blank rows gap after previous block)
        const lastRow = usedRange ? usedRange.getLastRow().getRowIndex() + 1 : 0;
        const startRow = lastRow === 0 ? 0 : lastRow + 2;

        let r = startRow;

        // Date label header
        const dateCell = sheet.getCell(r, 0);
        dateCell.setValue(person.dateLabel);
        dateCell.getFormat().getFont().setBold(true);
        dateCell.getFormat().getFont().setSize(12);
        r++;

        // Column headers
        const headers = ["Task", "Rate", "Qty", "Total"];
        for (let i = 0; i < headers.length; i++) {
            const cell = sheet.getCell(r, i + 1);
            cell.setValue(headers[i]);
            cell.getFormat().getFont().setItalic(true);
            cell.getFormat().getFont().setColor("#888888");
        }
        r++;

        // Task rows
        for (const row of person.rows) {
            const hasQty = row.qty > 0;
            sheet.getCell(r, 1).setValue(row.label);
            sheet.getCell(r, 2).setValue(row.rate);
            sheet.getCell(r, 3).setValue(row.qty);
            sheet.getCell(r, 4).setValue(row.total);
            if (hasQty) {
                for (let c = 1; c <= 4; c++) {
                    sheet.getCell(r, c).getFormat().getFont().setBold(true);
                }
            }
            sheet.getCell(r, 2).setNumberFormatLocal("$#,##0.00");
            sheet.getCell(r, 4).setNumberFormatLocal("$#,##0.00");
            r++;
        }

        // Subtotal
        sheet.getCell(r, 1).setValue("Total, less Reimbursements");
        sheet.getCell(r, 1).getFormat().getFont().setBold(true);
        sheet.getCell(r, 4).setValue(person.subtotal);
        sheet.getCell(r, 4).getFormat().getFont().setBold(true);
        sheet.getCell(r, 4).setNumberFormatLocal("$#,##0.00");
        r++;

        // Reimbursements
        sheet.getCell(r, 1).setValue("Reimbursements");
        sheet.getCell(r, 1).getFormat().getFont().setBold(true);
        r++;

        // Miles
        sheet.getCell(r, 1).setValue("Miles");
        sheet.getCell(r, 2).setValue(person.mileageRate);
        sheet.getCell(r, 2).setNumberFormatLocal("$#,##0.00");
        sheet.getCell(r, 3).setValue(person.miles);
        sheet.getCell(r, 4).setValue(person.milesTotal);
        sheet.getCell(r, 4).setNumberFormatLocal("$#,##0.00");
        r++;

        // Grand Total
        sheet.getCell(r, 1).setValue("Total");
        sheet.getCell(r, 1).getFormat().getFont().setBold(true);
        sheet.getCell(r, 4).setValue(person.grandTotal);
        sheet.getCell(r, 4).getFormat().getFont().setBold(true);
        sheet.getCell(r, 4).setNumberFormatLocal("$#,##0.00");
    }
}

interface PersonReport {
    personName: string;
    dateLabel: string;
    rows: { label: string; rate: number; qty: number; total: number }[];
    subtotal: number;
    reimbursements: number;
    mileageRate: number;
    miles: number;
    milesTotal: number;
    grandTotal: number;
}
