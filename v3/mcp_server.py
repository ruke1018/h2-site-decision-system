"""Local MCP stdio server, exposing a constrained fixture/user-input workspace.

Configure H2_INPUT_ROOT and H2_OUTPUT_ROOT outside the public repo for private data.
No network/API keys; external MCP provider is not represented as connected.
"""
import json, os, uuid
from pathlib import Path
from mcp.server.fastmcp import FastMCP
from harness import run
ROOT=Path(__file__).resolve().parent
INPUT=Path(os.environ.get('H2_INPUT_ROOT',ROOT/'fixtures')).resolve()
OUTPUT=Path(os.environ.get('H2_OUTPUT_ROOT',ROOT/'runs')).resolve()
mcp=FastMCP('h2-site-analysis')
def confined(base, name):
    candidate=(base/name).resolve()
    if base not in candidate.parents or not candidate.is_file():
        raise ValueError('Input must be a file inside configured workspace')
    return candidate
@mcp.tool()
def list_inputs() -> dict:
    """Discover input files permitted by the operator. No raw contents returned."""
    return {'files':sorted(p.name for p in INPUT.iterdir() if p.is_file() and p.suffix in ['.csv','.json']), 'external_provider':'NOT_CONNECTED_TO_LOCAL_SERVER'}
@mcp.tool()
def analyze_sites(sales_file:str, features_file:str, candidates_file:str, config_file:str) -> dict:
    """Run validated input → SQL → ML → evidence gate → DCF → report. Does not authorize investment."""
    OUTPUT.mkdir(parents=True,exist_ok=True)
    run_dir=OUTPUT/str(uuid.uuid4())
    record=run(*(confined(INPUT,name) for name in [sales_file,features_file,candidates_file,config_file]),run_dir)
    return {'run_key':run_dir.name,'run_id':record['run_id'],'status':record['status'],'model':record.get('model'),'decisions':record['decisions'],'trace':record['trace']}
@mcp.tool()
def get_run_report(run_key:str) -> str:
    """Read run's Markdown report by returned run key."""
    uuid.UUID(run_key)
    return confined(OUTPUT,run_key+'/report.md').read_text(encoding='utf-8')
if __name__=='__main__': mcp.run(transport='stdio')
