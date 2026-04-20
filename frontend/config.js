window.PRODUCTS = [
  { name: "PET Bottles", hsn: "1234" },
  { name: "PET Flakes", hsn: "3456" },
  { name: "Granules", hsn: "5678" }
];

window.CONFIG = {
  API_BASE_URL:
    window.location.protocol === "file:"
      ? "http://localhost:5000"
      : window.location.origin,
  HSN_CODE: "39159042",

  constitutions: [
    "Proprietorship",
    "Private Limited",
    "LLP",
    "NGO",
    "Partnership",
    "Public Company",
    "One Person Company"
  ],

  vendorTypes: ["Recycler", "Trader"],

  documents: [
    { name: "Geo Tag Photo", key: "geo_tag_photo", type: "geoTag" },
    { name: "Company PAN", key: "company_pan", hideFor: ["Proprietorship"] },
    { name: "Company GST", key: "company_gst" },
    { name: "Updated MSME", key: "msme" },
    { name: "Authorised Person Aadhar", key: "aadhar" },
	{ name: "Authorised Person PAN", key: "pan" },
    { name: "Cancel Cheque", key: "cheque" },
	{
	  name: "GSTR3B (Last 3 Months)",
	  key: "gstr3b",
	  type: "group",
	  count: 3
	},
    { name: "Company CIN", key: "cin", hideFor: ["Proprietorship"] },
    { name: "CTO", key: "cto", onlyForVendor: ["Recycler"] },
    { name: "CTE", key: "cte", onlyForVendor: ["Recycler"] },
    { name: "PWP", key: "pwp", onlyForVendor: ["Recycler"] },
    { name: "Screenshot of Bank Account added on GST Portal", key: "gst_bank" }
  ]
  
};
