import asyncio,os,sys,tempfile,unittest
from pathlib import Path
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
ROOT=Path(__file__).resolve().parents[1]
class MCPTest(unittest.IsolatedAsyncioTestCase):
    async def test_real_stdio_mcp(self):
        with tempfile.TemporaryDirectory() as tmp:
            params=StdioServerParameters(command=sys.executable,args=[str(ROOT/'mcp_server.py')],env={**os.environ,'H2_OUTPUT_ROOT':tmp})
            async with stdio_client(params) as (r,w):
                async with ClientSession(r,w) as client:
                    await client.initialize()
                    tools=await client.list_tools()
                    self.assertIn('analyze_sites',[t.name for t in tools.tools])
                    result=await client.call_tool('analyze_sites',{'sales_file':'sales.csv','features_file':'features.csv','candidates_file':'candidates_b.csv','config_file':'config.json'})
                    self.assertFalse(result.isError)
                    data=result.structuredContent or __import__('json').loads(result.content[0].text)
                    self.assertEqual(data['status'],'COMPLETE')
                    self.assertEqual(len(data['decisions']),6)
                    report=await client.call_tool('get_run_report',{'run_key':data['run_key']})
                    self.assertFalse(report.isError)
                    self.assertIn('H2 v3',report.content[0].text)
if __name__=='__main__': unittest.main()
