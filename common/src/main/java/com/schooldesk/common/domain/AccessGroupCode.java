package com.schooldesk.common.domain;

public enum AccessGroupCode {
    TEACHING("Teaching", "Own classes, attendance, marks, homework"),
    FEES_MANAGEMENT("Fees Management", "Fees, receipts, vouchers, expenses, payroll, ledgers"),
    OFFICE_MANAGEMENT("Office Management", "Admissions, student records, parent accounts, certificates, notices"),
    LIBRARY("Library", "Books, issue and return, fines");

    private final String label;
    private final String description;

    AccessGroupCode(String label, String description) {
        this.label = label;
        this.description = description;
    }

    public String getLabel() {
        return label;
    }

    public String getDescription() {
        return description;
    }
}
