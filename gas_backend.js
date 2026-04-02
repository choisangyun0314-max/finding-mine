/**
 * Google Apps Script for Minesweeper Spreadsheet Backend
 * ID: 1TU5651C5eqKm5qi-CJOEkEtPtAdKMlqOQ6AgGQnmZKk
 */

function doPost(e) {
  try {
    var ss = SpreadsheetApp.openById("1TU5651C5eqKm5qi-CJOEkEtPtAdKMlqOQ6AgGQnmZKk");
    var sheet = ss.getSheets()[0];
    
    var data = JSON.parse(e.postData.contents);
    var timestamp = new Date();
    var name = data.name;
    var finishtime = data.finishtime;
    var difficulty = data.difficulty || "Unknown";
    
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(["Timestamp", "Name", "FinishTime", "Difficulty"]);
    }
    
    sheet.appendRow([timestamp, name, finishtime, difficulty]);
    
    return ContentService.createTextOutput(JSON.stringify({ "result": "success" }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ "result": "error", "message": err.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function doGet() {
  try {
    var ss = SpreadsheetApp.openById("1TU5651C5eqKm5qi-CJOEkEtPtAdKMlqOQ6AgGQnmZKk");
    var sheet = ss.getSheets()[0];
    var data = sheet.getDataRange().getValues();
    
    if (data.length <= 1) return ContentService.createTextOutput(JSON.stringify([])).setMimeType(ContentService.MimeType.JSON);
    
    var headers = data[0];
    var rows = data.slice(1);
    
    var jsonData = rows.map(function(row) {
      var obj = {};
      headers.forEach(function(header, index) {
        obj[header.toLowerCase()] = row[index];
      });
      return obj;
    });
    
    return ContentService.createTextOutput(JSON.stringify(jsonData))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ "error": err.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}
