/**
 * Standalone React-PDF test to debug buffer generation
 */

import { Document, Page, Text, View, StyleSheet, pdf } from '@react-pdf/renderer';
import { createElement } from 'react';

const styles = StyleSheet.create({
  page: {
    flexDirection: 'column',
    backgroundColor: '#FFFFFF',
    padding: 24
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 20
  },
  text: {
    fontSize: 14,
    marginBottom: 10
  }
});

// Simple test document
const TestDocument = () => 
  createElement(Document, {},
    createElement(Page, { size: 'A4', style: styles.page },
      createElement(Text, { style: styles.title }, 'Test PDF Document'),
      createElement(Text, { style: styles.text }, 'This is a simple test to verify React-PDF works.'),
      createElement(Text, { style: styles.text }, 'If you see this PDF, the basic generation is working.')
    )
  );

async function testReactPDF() {
  console.log('Testing React-PDF API...');
  
  try {
    // Test 1: Basic pdf() call
    const doc = createElement(TestDocument);
    console.log('Document element created:', !!doc);
    
    // Test 2: pdf() instance
    const pdfInstance = pdf(doc);
    console.log('PDF instance type:', typeof pdfInstance);
    console.log('PDF instance keys:', Object.keys(pdfInstance));
    console.log('Has toBuffer method:', typeof pdfInstance.toBuffer === 'function');
    
    // Test 3: Different buffer methods
    if (typeof pdfInstance.toBuffer === 'function') {
      console.log('Trying toBuffer()...');
      const buffer1 = await pdfInstance.toBuffer();
      console.log('toBuffer() result:', {
        type: typeof buffer1,
        isBuffer: Buffer.isBuffer(buffer1),
        hasLength: buffer1?.length !== undefined,
        constructor: buffer1?.constructor?.name,
        keys: Object.keys(buffer1 || {}).slice(0, 5)
      });
    }
    
    // Test 4: Try toString method
    if (typeof pdfInstance.toString === 'function') {
      console.log('Trying toString()...');
      const string1 = await pdfInstance.toString();
      console.log('toString() result type:', typeof string1);
    }
    
    // Test 5: Try different approach - direct await
    try {
      console.log('Trying direct await...');
      const awaited = await pdfInstance;
      console.log('Direct await result:', {
        type: typeof awaited,
        isBuffer: Buffer.isBuffer(awaited),
        constructor: awaited?.constructor?.name
      });
    } catch (err) {
      console.log('Direct await failed:', err.message);
    }
    
    return { success: false, message: 'Could not generate valid buffer' };
    
  } catch (error) {
    console.error('React-PDF test failed:', error);
    return { success: false, error: error.message };
  }
}

export { testReactPDF };